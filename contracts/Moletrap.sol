// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {
    FHE,
    ebool,
    euint8,
    euint128,
    euint256,
    externalEuint128,
    externalEuint256
} from "@fhevm/solidity/lib/FHE.sol";

/// @title Moletrap
/// @notice A leak trap for a secret shared with partners. Every partner posts a bond and gets its own
///         version of the secret. Whoever sees a leaked version can report it: the contract finds the
///         partner it belongs to, burns the bond, and gives the witness the 24 words of a Zcash wallet.
/// @dev What the contract keeps encrypted: the secret, every version, the 24 words, every reported leak.
///      What becomes public: the number of the partner behind a right report, and nothing about the others.
contract Moletrap is ZamaBscConfig {
    /// @dev A secret is three numbers of 40 bits: bits 0 to 39, 40 to 79 and 80 to 119.
    ///      The contract adds a random mark from 0 to 127 to each of them.
    uint128 public constant MARK_MASK = 0x7F | (0x7F << 40) | (0x7F << 80);
    /// @notice How many versions a partner can get: 128 * 128 * 128.
    uint256 public constant VERSIONS = 2 ** 21;
    /// @notice A blind guess costs this many times what it wins on average.
    uint256 public constant GUESS_MARGIN = 10;
    /// @notice The bond is worth at least this many times the reward, so nobody reports itself for profit.
    uint256 public constant BOND_RATIO = 2;
    uint256 public constant MAX_PARTNERS = 20;
    /// @notice Bonds are never stuck longer than this after the deadline, even if a report is never settled.
    uint256 public constant SETTLEMENT_PERIOD = 7 days;
    /// @dev Lost bonds and lost stakes go here. Whoever earned them would gain by accusing or guessing.
    address private constant BURNED = address(0xdEaD);

    enum BondStatus {
        Missing,
        Posted,
        Seized,
        Refunded
    }

    struct Partner {
        address account;
        BondStatus status;
        address payer;
        euint128 version;
    }

    struct Trap {
        address team;
        uint64 deadline;
        uint32 openReports;
        uint128 bond;
        uint128 stake;
        euint128 secret;
        euint256 reward;
        ebool rewardGiven;
        string rewardWallet;
        Partner[] partners;
    }

    struct Report {
        uint256 trapId;
        address relay;
        bool settled;
        euint8 leaker;
        euint256 maskedAnswer;
    }

    Trap[] private _traps;
    Report[] private _reports;
    /// @dev Report number plus one, so that zero means "never used".
    mapping(bytes32 maskHandle => uint256) private _reportOfMask;

    /// @notice BNB that an account can withdraw.
    mapping(address account => uint256) public credits;

    event TrapCreated(uint256 indexed trapId, address indexed team, uint256 bond, uint256 stake, uint256 deadline);
    event BondPosted(uint256 indexed trapId, uint256 indexed partner, address account, address payer);
    event LeakReported(uint256 indexed trapId, uint256 indexed reportId, address indexed relay);
    event ReportSettled(uint256 indexed trapId, uint256 indexed reportId, uint256 leaker);
    event BondSeized(uint256 indexed trapId, uint256 indexed partner, uint256 amount);
    event BondRefunded(uint256 indexed trapId, uint256 indexed partner, uint256 amount);
    event Withdrawn(address indexed account, uint256 amount);

    error UnknownTrap();
    error UnknownPartner();
    error UnknownReport();
    error WrongPartnerCount();
    error WrongAmount();
    error DeadlinePassed();
    error DeadlineNotPassed();
    error BondTooLow();
    error BondNotPending();
    error NoBondPosted();
    error ProofRequired();
    error MaskAlreadyUsed();
    error AlreadySettled();
    error ReportsStillOpen();
    error NothingToWithdraw();
    error TransferFailed();

    /// @notice Opens a trap. The secret and the 24 words arrive encrypted.
    /// @param accounts One account per partner: the only one that will read this partner's version.
    /// @param bond What every partner locks, in wei.
    /// @param rewardValue What the Zcash wallet is worth, in wei. Declared by the team, not checked here.
    /// @param rewardWallet What anyone needs to look inside the Zcash wallet: viewing key and start block.
    function createTrap(
        address[] calldata accounts,
        uint128 bond,
        uint128 rewardValue,
        uint64 deadline,
        string calldata rewardWallet,
        externalEuint128 secret,
        externalEuint256 reward,
        bytes calldata inputProof
    ) external returns (uint256 trapId) {
        if (accounts.length < 2 || accounts.length > MAX_PARTNERS) revert WrongPartnerCount();
        if (deadline <= block.timestamp) revert DeadlinePassed();
        if (bond == 0 || bond < BOND_RATIO * rewardValue) revert BondTooLow();
        if (inputProof.length == 0) revert ProofRequired();

        trapId = _traps.length;
        Trap storage trap = _traps.push();
        trap.team = msg.sender;
        trap.deadline = deadline;
        trap.bond = bond;
        trap.stake = guessPrice(accounts.length, bond, rewardValue);
        trap.rewardWallet = rewardWallet;
        for (uint256 i = 0; i < accounts.length; i++) {
            if (accounts[i] == address(0)) revert UnknownPartner();
            trap.partners.push().account = accounts[i];
        }

        trap.secret = FHE.allowThis(FHE.fromExternal(secret, inputProof));
        trap.reward = FHE.allowThis(FHE.fromExternal(reward, inputProof));
        trap.rewardGiven = FHE.allowThis(FHE.asEbool(false));

        emit TrapCreated(trapId, msg.sender, bond, trap.stake, deadline);
    }

    /// @notice Locks the bond of a partner and draws its version. Only the partner can read it.
    /// @dev Anyone may pay, for example the company of the partner. The bond goes back to the payer.
    /// @param partner Partner number, from 1.
    function postBond(uint256 trapId, uint256 partner) external payable {
        Trap storage trap = _trap(trapId);
        Partner storage entry = _partner(trap, partner);
        if (block.timestamp > trap.deadline) revert DeadlinePassed();
        if (entry.status != BondStatus.Missing) revert BondNotPending();
        if (msg.value != trap.bond) revert WrongAmount();

        entry.status = BondStatus.Posted;
        entry.payer = msg.sender;

        euint128 version = FHE.add(trap.secret, FHE.and(FHE.randEuint128(), MARK_MASK));
        FHE.allowThis(version);
        FHE.allow(version, entry.account);
        entry.version = version;

        emit BondPosted(trapId, partner, entry.account, msg.sender);
    }

    /// @notice Reports a leaked version. Sent by a relay, so the witness needs no BNB and no account.
    /// @dev The answer is published as `answer XOR mask`: only the witness, who chose the mask, can read it.
    ///      Three rules protect the mask:
    ///      - one proof covers the leak and the mask, so a relay cannot put its own mask;
    ///      - a mask works once, in the whole contract. A second answer with the same mask would reveal it;
    ///      - no function accepts a leak without a mask.
    function reportLeak(
        uint256 trapId,
        externalEuint128 leakInput,
        externalEuint256 maskInput,
        bytes calldata inputProof
    ) external payable returns (uint256 reportId) {
        Trap storage trap = _trap(trapId);
        if (block.timestamp > trap.deadline) revert DeadlinePassed();
        if (msg.value != trap.stake) revert WrongAmount();
        // Without a proof, the library accepts any value the sender may already use.
        if (inputProof.length == 0) revert ProofRequired();
        bytes32 maskHandle = externalEuint256.unwrap(maskInput);
        if (_reportOfMask[maskHandle] != 0) revert MaskAlreadyUsed();
        reportId = _reports.length;
        _reportOfMask[maskHandle] = reportId + 1;

        euint8 leaker = _findLeaker(trap, FHE.fromExternal(leakInput, inputProof));
        euint256 maskedAnswer = _answer(trap, leaker, FHE.fromExternal(maskInput, inputProof));

        FHE.allowThis(leaker);
        FHE.makePubliclyDecryptable(leaker);
        FHE.allowThis(maskedAnswer);
        FHE.makePubliclyDecryptable(maskedAnswer);

        _reports.push(Report(trapId, msg.sender, false, leaker, maskedAnswer));
        trap.openReports++;
        emit LeakReported(trapId, reportId, msg.sender);
    }

    /// @notice Writes the result of a report on chain. Anyone can call it with the proof signed by Zama.
    /// @dev Right report: the bond is burned and the stake goes back to the relay.
    ///      Wrong report: the stake is burned.
    ///      The team never earns either. Otherwise it would gain by accusing a partner that leaked nothing.
    /// @param leaker Partner number, or 0 if the leak belongs to nobody.
    function settle(uint256 reportId, uint8 leaker, bytes calldata decryptionProof) external {
        if (reportId >= _reports.length) revert UnknownReport();
        Report storage report = _reports[reportId];
        if (report.settled) revert AlreadySettled();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(report.leaker);
        FHE.checkSignatures(handles, abi.encode(leaker), decryptionProof);

        Trap storage trap = _traps[report.trapId];
        report.settled = true;
        trap.openReports--;
        emit ReportSettled(report.trapId, reportId, leaker);

        if (leaker == 0) {
            _send(BURNED, trap.stake);
            return;
        }
        credits[report.relay] += trap.stake;

        Partner storage entry = trap.partners[leaker - 1];
        if (entry.status == BondStatus.Posted) {
            entry.status = BondStatus.Seized;
            emit BondSeized(report.trapId, leaker, trap.bond);
            _send(BURNED, trap.bond);
        }
    }

    /// @notice Gives the bond back after the deadline, once every report is settled.
    /// @dev Anyone can call it: the money always goes to the account that paid the bond.
    function refundBond(uint256 trapId, uint256 partner) external {
        Trap storage trap = _trap(trapId);
        Partner storage entry = _partner(trap, partner);
        if (block.timestamp <= trap.deadline) revert DeadlineNotPassed();
        if (entry.status != BondStatus.Posted) revert BondNotPending();
        if (trap.openReports != 0 && block.timestamp <= trap.deadline + SETTLEMENT_PERIOD) revert ReportsStillOpen();

        entry.status = BondStatus.Refunded;
        credits[entry.payer] += trap.bond;
        emit BondRefunded(trapId, partner, trap.bond);
    }

    /// @notice Sends the caller everything it is owed.
    function withdraw() external {
        uint256 amount = credits[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        credits[msg.sender] = 0;
        emit Withdrawn(msg.sender, amount);
        _send(msg.sender, amount);
    }

    /// @notice The stake of a report. A blind guess is right once in `VERSIONS / partners` tries: on average
    ///         it costs `GUESS_MARGIN` times the bond and the reward together, and wins the reward only.
    /// @dev Someone who already knows two of the three numbers has 128 tries left, and pays much less.
    function guessPrice(uint256 partners, uint256 bond, uint256 rewardValue) public pure returns (uint128) {
        return uint128((GUESS_MARGIN * partners * (bond + rewardValue)) / VERSIONS + 1);
    }

    /// @notice The report made with this mask, so a witness who closed the page can still read the answer.
    /// @param maskHandle The encrypted mask, as sent to `reportLeak`.
    function reportOf(bytes32 maskHandle) external view returns (uint256 reportId) {
        reportId = _reportOfMask[maskHandle];
        if (reportId == 0) revert UnknownReport();
        reportId--;
    }

    function trapCount() external view returns (uint256) {
        return _traps.length;
    }

    function getTrap(
        uint256 trapId
    )
        external
        view
        returns (
            address team,
            uint256 deadline,
            uint256 bond,
            uint256 stake,
            uint256 openReports,
            uint256 partners,
            string memory rewardWallet
        )
    {
        Trap storage trap = _trap(trapId);
        return (
            trap.team,
            trap.deadline,
            trap.bond,
            trap.stake,
            trap.openReports,
            trap.partners.length,
            trap.rewardWallet
        );
    }

    /// @dev `version` is the handle of the encrypted version. Only `account` can decrypt it.
    function getPartner(
        uint256 trapId,
        uint256 partner
    ) external view returns (address account, address payer, BondStatus status, euint128 version) {
        Partner storage entry = _partner(_trap(trapId), partner);
        return (entry.account, entry.payer, entry.status, entry.version);
    }

    /// @dev `leaker` and `maskedAnswer` are handles that anyone can decrypt. Only the witness, who knows
    ///      the mask, can turn the masked answer into the 24 words.
    function getReport(
        uint256 reportId
    ) external view returns (uint256 trapId, address relay, bool settled, euint8 leaker, euint256 maskedAnswer) {
        if (reportId >= _reports.length) revert UnknownReport();
        Report storage report = _reports[reportId];
        return (report.trapId, report.relay, report.settled, report.leaker, report.maskedAnswer);
    }

    /// @dev Compares the leak with every version. The work is the same whatever the result.
    function _findLeaker(Trap storage trap, euint128 leak) private returns (euint8 leaker) {
        leaker = FHE.asEuint8(0);
        bool compared;
        for (uint256 i = 0; i < trap.partners.length; i++) {
            Partner storage entry = trap.partners[i];
            if (entry.status == BondStatus.Missing) continue;
            leaker = FHE.select(FHE.eq(leak, entry.version), FHE.asEuint8(uint8(i + 1)), leaker);
            compared = true;
        }
        if (!compared) revert NoBondPosted();
    }

    /// @dev The first right report gets the 24 words, any other gets zero. Nobody can tell from outside
    ///      which one it was before the results are public, so the "only once" is an encrypted boolean.
    function _answer(Trap storage trap, euint8 leaker, euint256 mask) private returns (euint256) {
        ebool isRight = FHE.ne(leaker, 0);
        ebool wins = FHE.and(isRight, FHE.not(trap.rewardGiven));
        trap.rewardGiven = FHE.allowThis(FHE.or(trap.rewardGiven, isRight));
        return FHE.xor(FHE.select(wins, trap.reward, FHE.asEuint256(0)), mask);
    }

    function _trap(uint256 trapId) private view returns (Trap storage) {
        if (trapId >= _traps.length) revert UnknownTrap();
        return _traps[trapId];
    }

    function _partner(Trap storage trap, uint256 partner) private view returns (Partner storage) {
        if (partner == 0 || partner > trap.partners.length) revert UnknownPartner();
        return trap.partners[partner - 1];
    }

    function _send(address to, uint256 amount) private {
        (bool sent, ) = to.call{value: amount}("");
        if (!sent) revert TransferFailed();
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {FHE, ebool, euint32, euint256, externalEuint32, externalEuint256} from "@fhevm/solidity/lib/FHE.sol";

/// @title RelayedWitnessDrop
/// @notice Risk test, option B: a relay pays the gas and still cannot read the reward.
/// @dev The witness encrypts the mark and a random mask in one input proof. The contract publishes
///      `answer XOR mask`, which only the holder of the mask can read.
///      Feasibility check, not the final contract: no bond, no stake and no single-use reward.
contract RelayedWitnessDrop is ZamaBscConfig {
    address public immutable TEAM;
    bool public loaded;

    euint32 private _mark;
    euint256 private _reward;
    euint256[] private _maskedAnswers;

    event Loaded();
    event Claimed(uint256 indexed claimId, address indexed relay);

    error NotTeam();
    error AlreadyLoaded();
    error NotLoaded();

    constructor() {
        TEAM = msg.sender;
    }

    /// @notice Stores the encrypted mark and the encrypted 256-bit reward. Works once.
    function load(externalEuint32 mark, externalEuint256 reward, bytes calldata inputProof) external {
        if (msg.sender != TEAM) revert NotTeam();
        if (loaded) revert AlreadyLoaded();
        loaded = true;

        _mark = FHE.fromExternal(mark, inputProof);
        _reward = FHE.fromExternal(reward, inputProof);
        FHE.allowThis(_mark);
        FHE.allowThis(_reward);
        emit Loaded();
    }

    /// @notice Publishes the masked answer: `reward XOR mask` if the mark is right, `mask` otherwise.
    /// @dev One proof covers both inputs, so a relay cannot swap the mask of a witness for its own.
    ///      Never add a function that accepts a guess without its mask: a relay could replay the guess there.
    function claim(
        externalEuint32 guess,
        externalEuint256 mask,
        bytes calldata inputProof
    ) external returns (uint256 claimId) {
        if (!loaded) revert NotLoaded();

        ebool isRight = FHE.eq(FHE.fromExternal(guess, inputProof), _mark);
        euint256 answer = FHE.select(isRight, _reward, FHE.asEuint256(0));
        euint256 maskedAnswer = FHE.xor(answer, FHE.fromExternal(mask, inputProof));

        claimId = _maskedAnswers.length;
        _maskedAnswers.push(maskedAnswer);
        FHE.allowThis(maskedAnswer);
        FHE.makePubliclyDecryptable(maskedAnswer);
        emit Claimed(claimId, msg.sender);
    }

    /// @notice Returns the handle of a masked answer. Anyone may decrypt it.
    function maskedAnswerOf(uint256 claimId) external view returns (euint256) {
        return _maskedAnswers[claimId];
    }
}

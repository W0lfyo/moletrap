// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {FHE, euint8, euint128, externalEuint128} from "@fhevm/solidity/lib/FHE.sol";

/// @title DrawnMarks
/// @notice Risk test: the contract draws the marks, and only the number of the leaking partner is revealed.
/// @dev Feasibility check, not the final contract: no bond, no stake, no reward.
contract DrawnMarks is ZamaBscConfig {
    /// @dev Three numbers of 40 bits in one encrypted value. The contract moves the last 7 bits of each.
    uint128 public constant MARK_MASK = 0x7F | (0x7F << 40) | (0x7F << 80);

    address[] public partners;
    uint8 public leaker;

    euint128[] private _versions;
    euint8 private _verdict;

    constructor(address[] memory partners_) {
        partners = partners_;
    }

    /// @notice Gives each partner its own version of the secret. The caller learns no mark.
    function draw(externalEuint128 secretInput, bytes calldata inputProof) external {
        euint128 secret = FHE.fromExternal(secretInput, inputProof);
        for (uint256 i = 0; i < partners.length; i++) {
            euint128 version = FHE.add(secret, FHE.and(FHE.randEuint128(), MARK_MASK));
            FHE.allowThis(version);
            FHE.allow(version, partners[i]);
            _versions.push(version);
        }
    }

    /// @notice Compares a leaked version with all of them. Only the number of the partner becomes public.
    function accuse(externalEuint128 leakedInput, bytes calldata inputProof) external {
        euint128 leaked = FHE.fromExternal(leakedInput, inputProof);
        euint8 number = FHE.asEuint8(0);
        for (uint256 i = 0; i < _versions.length; i++) {
            number = FHE.select(FHE.eq(leaked, _versions[i]), FHE.asEuint8(uint8(i + 1)), number);
        }
        _verdict = number;
        FHE.allowThis(number);
        FHE.makePubliclyDecryptable(number);
    }

    /// @notice Writes the number on chain, if the Zama key holders signed it.
    function reveal(uint8 number, bytes calldata decryptionProof) external {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(_verdict);
        FHE.checkSignatures(handles, abi.encode(number), decryptionProof);
        leaker = number;
    }

    function versionOf(uint256 partner) external view returns (euint128) {
        return _versions[partner];
    }

    function verdict() external view returns (euint8) {
        return _verdict;
    }
}

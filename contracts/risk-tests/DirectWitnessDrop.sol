// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {FHE, ebool, euint32, euint256, externalEuint32, externalEuint256} from "@fhevm/solidity/lib/FHE.sol";

/// @title DirectWitnessDrop
/// @notice Risk test, option A: the witness sends the transaction and decrypts the answer alone.
/// @dev Feasibility check, not the final contract: no bond, no stake and no single-use reward.
contract DirectWitnessDrop is ZamaBscConfig {
    address public immutable TEAM;
    bool public loaded;

    euint32 private _mark;
    euint256 private _reward;
    mapping(address witness => euint256) private _answers;

    event Loaded();
    event Claimed(address indexed witness);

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

    /// @notice Gives the caller an encrypted answer: the reward if the mark is right, zero otherwise.
    /// @dev The transaction looks the same in both cases. Only the caller can read the answer.
    function claim(externalEuint32 guess, bytes calldata inputProof) external {
        if (!loaded) revert NotLoaded();

        ebool isRight = FHE.eq(FHE.fromExternal(guess, inputProof), _mark);
        euint256 answer = FHE.select(isRight, _reward, FHE.asEuint256(0));

        _answers[msg.sender] = answer;
        FHE.allowThis(answer);
        FHE.allow(answer, msg.sender);
        emit Claimed(msg.sender);
    }

    /// @notice Returns the handle of the encrypted answer, not its value.
    function answerOf(address witness) external view returns (euint256) {
        return _answers[witness];
    }
}

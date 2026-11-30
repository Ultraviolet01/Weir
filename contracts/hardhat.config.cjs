require("@nomicfoundation/hardhat-toolbox");
const { subtask } = require("hardhat/config");
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require("hardhat/builtin-tasks/task-names");

// Use the solc npm package (solcjs) instead of downloading a native compiler,
// so builds work where binaries.soliditylang.org is unreachable.
const SOLC = "0.8.30";
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async (args, hre, runSuper) => {
  if (args.solcVersion === SOLC) {
    const compilerPath = require.resolve("solc/soljson.js");
    return { compilerPath, isSolcJs: true, version: args.solcVersion, longVersion: require("solc/package.json").version };
  }
  return runSuper();
});

const accounts = process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : [];

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: { version: SOLC, settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun", viaIR: true } },
  networks: {
    unichainSepolia: { url: process.env.UNICHAIN_SEPOLIA_RPC_URL || "https://sepolia.unichain.org", chainId: 1301, accounts },
    lasna: { url: process.env.LASNA_RPC_URL || "https://lasna-rpc.rnk.dev", chainId: 5318007, accounts },
  },
};

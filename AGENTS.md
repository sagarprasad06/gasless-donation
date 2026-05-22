# AGENTS.md

Stack: Vite + React + TS | Tailwind CSS v4 | ethers.js v6 | `@tychilabs/react-ugf` | Solidity (Hardhat) | Base Sepolia

## Commands

```
npm run dev              # Vite dev server
npm run build            # tsc -b + vite build (no separate linter)
npm run preview          # vite preview
npm run compile          # hardhat compile
npm run deploy           # hardhat run scripts/deploy.cjs --network baseSepolia
npm run test             # hardhat test (mocha + chai via hardhat-toolbox)
npx hardhat node         # local node; deploy with --network localhost
```

## Contract (`contracts/Donation.sol`)

- `donate(string cause, uint256 amount)` — records donation, emits `DonationReceived` + first-time-per-cause `BadgeMinted`. UGF handles gas; donor never needs ETH.
- `withdraw()` — owner-only. No renounce.
- `donationCount`, `totalPerCause(string)`, `donations(uint256)` — on-chain state that the frontend polls every 15s via `JsonRpcProvider`.
- `hasBadge(address, bytes32)` — per-cause badge per donor (one-time on first donation to that cause).

## Frontend quirks

- **Demo mode** — landing page "Try Demo — No Wallet Needed". Uses random address, skips MetaMask/UGF. Quickest way to test.
- **Donation flow** — calls `openUGF()` with encoded `donate` calldata; UGF modal sponsors gas.
- **ABI** is manually maintained in `src/abi/index.ts` (`as const`). No typechain.
- **Constants** (address, chain ID, causes) in `src/config/index.ts`.
- **Tailwind v4**: no `tailwind.config.js`; styles in `src/styles/App.css` with `@import "tailwindcss"`.
- **`index.html`** uses `<html class="dark">` (dark mode default).
- **`src/vite-env.d.ts`** declares `window.ethereum?: Eip1193Provider`.
- Polling reads `donationCount` / `totalPerCause` via `JsonRpcProvider` every 15s.

## Deployment

1. `.env` needs `PRIVATE_KEY` (without `0x` — Hardhat config auto-prepends it).
2. Wallet needs Base Sepolia ETH for deploy gas.
3. `npm run compile && npm run deploy`
4. Chain: `84532`. Settlement coin: `TYI_MOCK_USD`. Faucet: https://universalgasframework.com/faucets
5. Deployed at `0x7d0a54Cf854A3e9F2EE8F6d9ce25d8eB2945c7C0` (Base Sepolia).

## Hardhat CJS constraint

`hardhat.config.cjs`, `scripts/deploy.cjs`, `test/Donation.test.cjs` — all `.cjs` because `package.json` has `"type": "module"`. Do not rename.

## Known SDK patch (re-apply after `npm install`)

`@tychilabs/react-ugf@1.0.8`'s `buildTx` sends the tx itself and returns `{ hash, wait }`, but `@tychilabs/ugf-testnet-js@0.1.3`'s `sponsorAndExecute` expects a raw `TransactionRequest`. Fix both `dist/index.mjs` and `dist/index.js` in `node_modules/@tychilabs/react-ugf`:

```diff
-          const freshSigner = await s.provider.getSigner();
-          const gasLimit = await freshSigner.estimateGas(tx);
-          const txHash = await freshSigner.provider.send("eth_sendTransaction", [{ ... }]);
-          return { hash: txHash, wait: async () => ({ hash: txHash, status: 1 }) };
+          return tx;
```

## Misc

- `.env` contains a real `PRIVATE_KEY` — **never commit**. Listed in `.gitignore`.
- `artifacts/`, `cache/`, `typechain-types/` — gitignored.
- `noUnusedLocals` / `noUnusedParameters` are `false` — no errors for unused vars.

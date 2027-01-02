# @onstack/openbroker

OpenBroker is a reusable, read-only broker connector library for Node.js and TypeScript.
It normalises accounts, balances, positions, transactions and (where the broker reports them
read-only) orders from official broker APIs into one small, type-safe interface. It also provides
encrypted credential storage, a connector registry and a sync service. No connector places,
changes or cancels orders.

It powers the broker layer of [Qualo](https://qualo.io) and is distributed as a GitHub package only
(no npm registry release): `@onstack/openbroker` builds itself on install with the `prepare` script.

## Install

```bash
npm install github:jasonplumb/onstack-qualo-openbroker#v1.0.0
```

Pin the tag `v1.0.0`. npm runs `prepare` (`npm run build`) so `dist/src` is compiled on install.

## What it does

- **One interface.** Every connector implements `Connector` with `connect`, `listAccounts`,
  `getBalances`, `getPositions`, `getTransactions`, optional read-only `getOrders` and `disconnect`.
- **Normalised output.** Amounts are canonical decimal strings, timestamps are ISO 8601 UTC,
  ids and broker ids are stable, and every derived or missing field carries a `fieldNotes` entry.
- **Safe by default.** Connectors are read-only (`capabilities: { read: true, write: false }`),
  never log credentials, redact secrets from broker error messages and throw `OpenBrokerError`
  values with stable codes.
- **Encrypted credentials.** API keys are encrypted with AES-256-GCM per user and broker through a
  pluggable `StorageAdapter` (`MemoryStorage` is included for tests and demos).
- **Testable transport.** Connectors receive an injectable `HttpClient`, so every connector is
  unit tested against mocked responses with no network access.

## How it works

```
src/core/            types, errors, decimal math, encryption, HTTP, registry, OpenBroker service
src/connectors/      one folder per broker plus the registry (src/connectors/index.ts)
test/                node:test suites with MockHttpClient
assets/icons/        64x64 PNG logos for the supported brokers
```

The host creates one `OpenBroker` instance with a storage adapter and a stable encryption key,
connects each user's brokers, then calls `sync(userId)`. `OpenBroker` decrypts the credentials in
memory, passes a `ConnectorContext` to the connector and returns a `SyncResult`.

```js
import { createOpenBroker, generateEncryptionKey, MemoryStorage } from '@onstack/openbroker';

// MemoryStorage and a random key are for this local demo only.
// Production: use your database StorageAdapter and a stable key from a secret manager.
const openbroker = createOpenBroker({
  storage: new MemoryStorage(),
  encryptionKey: process.env.OPENBROKER_ENCRYPTION_KEY ?? generateEncryptionKey(),
});

const userId = 'user_123';

await openbroker.connect('DEMO', userId);
const result = await openbroker.sync(userId);
console.log(JSON.stringify(result, null, 2));
```

Connect a real broker with the user's own credentials:

```js
await openbroker.connect('TRADING212', userId, {
  apiKey: process.env.T212_API_KEY,
  apiSecret: process.env.T212_API_SECRET,
  accountType: 'invest', // or 'isa'
});

await openbroker.connect('CLEAR', userId, {
  apiKey: process.env.CLEAR_API_KEY,
  apiSecret: process.env.CLEAR_API_SECRET,
  privateKey: process.env.CLEAR_PRIVATE_KEY, // RSA private key in PEM format
});
```

A runnable demo is in [`examples/demo-sync.ts`](examples/demo-sync.ts). Run it with
`npm run example`. Set `ALPACA_API_KEY` and `ALPACA_API_SECRET` (and optionally
`ALPACA_ENVIRONMENT=paper`) to include a real Alpaca account in that sync.

## Required environment names

The library reads no environment variables itself. These are the names Qualo and the example use;
no key values are committed to this repository. Use a secret manager in production.

| Broker | Environment names | Credential fields |
| --- | --- | --- |
| host | `OPENBROKER_ENCRYPTION_KEY` (32 bytes hex/base64 or 32 chars) | `encryptionKey` option |
| `DEMO` | none | none |
| `ALPACA` | `ALPACA_API_KEY`, `ALPACA_API_SECRET`, `ALPACA_ENVIRONMENT` (optional, `paper` or `live`) | `apiKey`, `apiSecret`, `environment` |
| `INTERACTIVE_BROKERS` | `IBKR_FLEX_TOKEN`, `IBKR_FLEX_QUERY_ID` | `token`, `queryId` |
| `MOOMOO` | `MOOMOO_ACCESS_TOKEN` | `accessToken` |
| `QUESTRADE` | `QUESTRADE_REFRESH_TOKEN` | `refreshToken` (or `accessToken` + `apiServer`) |
| `TRADESTATION` | `TRADESTATION_ACCESS_TOKEN` | `accessToken`, `environment` (`live` or `sim`) |
| `TRADIER` | `TRADIER_ACCESS_TOKEN` | `accessToken`, `environment` (`live` or `sandbox`) |
| `WEBULL` | `WEBULL_APP_KEY`, `WEBULL_APP_SECRET`, `WEBULL_ACCESS_TOKEN` | `appKey`, `appSecret`, `accessToken`, `environment` |
| `ETORO` | `ETORO_API_KEY`, `ETORO_USER_KEY` | `apiKey`, `userKey` |
| `TRADING212` | `T212_API_KEY`, `T212_API_SECRET` | `apiKey`, `apiSecret`, `accountType` (`invest` or `isa`) |
| `BINANCE` | `BINANCE_API_KEY`, `BINANCE_API_SECRET` | `apiKey`, `apiSecret`, optional `symbols` |
| `COINBASE` | `COINBASE_API_KEY_NAME`, `COINBASE_PRIVATE_KEY` | `apiKeyName`, `privateKey` |
| `KRAKEN` | `KRAKEN_API_KEY`, `KRAKEN_API_SECRET` | `apiKey`, `apiSecret` |
| `UPSTOX` | `UPSTOX_ACCESS_TOKEN` | `accessToken` |
| `ZERODHA` | `ZERODHA_API_KEY`, `ZERODHA_ACCESS_TOKEN` | `apiKey`, `accessToken` |
| `CLEAR` | `CLEAR_API_KEY`, `CLEAR_API_SECRET`, `CLEAR_PRIVATE_KEY` | `apiKey`, `apiSecret`, `privateKey` (RSA PEM) |
| `TIGER` | `TIGER_CLIENT_ID`, `TIGER_CLIENT_SECRET`, `TIGER_UID` | `clientId`, `clientSecret`, `uid`, optional `accountId`, `baseUrl` |
| `OANDA` | `OANDA_API_TOKEN`, `OANDA_ACCOUNT_ID` (optional), `OANDA_ENVIRONMENT` | `apiToken`, `environment` (`live` or `practice`), optional `accountId` |
| `IG` | `IG_API_KEY`, `IG_IDENTIFIER`, `IG_PASSWORD`, `IG_ENVIRONMENT` | `apiKey`, `identifier`, `password`, `environment` (`live` or `demo`) |
| `ANGEL_ONE` | `ANGEL_ONE_API_KEY`, `ANGEL_ONE_CLIENT_CODE`, `ANGEL_ONE_PASSWORD`, `ANGEL_ONE_TOTP_SECRET` | `apiKey`, `clientCode`, `password`, `totp` or `totpSecret`, optional `accessToken` |
| `KIWOOM` | `KIWOOM_APP_KEY`, `KIWOOM_APP_SECRET`, `KIWOOM_ENVIRONMENT` | `appKey`, `appSecret`, optional `environment` (`live` or `mock`), optional `accountId` |
| `PPI` | `PPI_API_KEY`, `PPI_API_SECRET`, `PPI_AUTHORIZED_CLIENT`, `PPI_CLIENT_KEY`, `PPI_ENVIRONMENT` | `apiKey`, `apiSecret`, `authorizedClient`, `clientKey`, `environment` (`live` or `sandbox`) |
| `OKX` | `OKX_API_KEY`, `OKX_API_SECRET`, `OKX_PASSPHRASE` | `apiKey`, `apiSecret`, `passphrase` |
| `BYBIT` | `BYBIT_API_KEY`, `BYBIT_API_SECRET` | `apiKey`, `apiSecret` |
| `BITFLYER` | `BITFLYER_API_KEY`, `BITFLYER_API_SECRET` | `apiKey`, `apiSecret` |
| `GEMINI` | `GEMINI_API_KEY`, `GEMINI_API_SECRET`, `GEMINI_ENVIRONMENT` | `apiKey`, `apiSecret`, `environment` (`live` or `sandbox`) |
| `BTC_MARKETS` | `BTCMARKETS_API_KEY`, `BTCMARKETS_API_SECRET` | `apiKey`, `apiSecret` |
| `BITSTAMP` | `BITSTAMP_API_KEY`, `BITSTAMP_API_SECRET` | `apiKey`, `apiSecret` |
| `BITFINEX` | `BITFINEX_API_KEY`, `BITFINEX_API_SECRET` | `apiKey`, `apiSecret` |
| `KUCOIN` | `KUCOIN_API_KEY`, `KUCOIN_API_SECRET`, `KUCOIN_PASSPHRASE` | `apiKey`, `apiSecret`, `passphrase` |
| `GATEIO` | `GATEIO_API_KEY`, `GATEIO_API_SECRET` | `apiKey`, `apiSecret`, optional `symbol` |
| `CRYPTO_COM` | `CRYPTO_COM_API_KEY`, `CRYPTO_COM_API_SECRET` | `apiKey`, `apiSecret` |
| `BITGET` | `BITGET_API_KEY`, `BITGET_API_SECRET`, `BITGET_PASSPHRASE` | `apiKey`, `apiSecret`, `passphrase` |
| `MEXC` | `MEXC_API_KEY`, `MEXC_API_SECRET`, `MEXC_SYMBOL` | `apiKey`, `apiSecret`, optional `symbol` |
| `HTX` | `HTX_API_KEY`, `HTX_API_SECRET`, `HTX_SYMBOL` | `apiKey`, `apiSecret`, optional `symbol` |
| `UPBIT` | `UPBIT_API_KEY`, `UPBIT_API_SECRET` | `apiKey`, `apiSecret` |
| `BITHUMB` | `BITHUMB_API_KEY`, `BITHUMB_API_SECRET` | `apiKey`, `apiSecret` |
| `COINONE` | `COINONE_API_KEY`, `COINONE_API_SECRET`, `COINONE_QUOTE_CURRENCY`, `COINONE_TARGET_CURRENCY` | `apiKey`, `apiSecret`, optional `quoteCurrency`, `targetCurrency` |
| `KORBIT` | `KORBIT_API_KEY`, `KORBIT_API_SECRET`, `KORBIT_SYMBOL` | `apiKey`, `apiSecret`, optional `symbol` |
| `COINCHECK` | `COINCHECK_API_KEY`, `COINCHECK_API_SECRET` | `apiKey`, `apiSecret` |
| `BACKPACK` | `BACKPACK_API_KEY`, `BACKPACK_API_SECRET` | `apiKey` (public key), `apiSecret` (base64 Ed25519 secret) |
| `DERIBIT` | `DERIBIT_CLIENT_ID`, `DERIBIT_CLIENT_SECRET` | `apiKey`, `apiSecret` (OAuth2 client id and secret) |
| `BITMART` | `BITMART_API_KEY`, `BITMART_API_SECRET`, `BITMART_MEMO` | `apiKey`, `apiSecret`, optional `memo` |
| `LBANK` | `LBANK_API_KEY`, `LBANK_API_SECRET` | `apiKey`, `apiSecret` |
| `XT` | `XT_API_KEY`, `XT_API_SECRET`, `XT_SYMBOL` | `apiKey`, `apiSecret`, optional `symbol` |
| `PHEMEX` | `PHEMEX_API_KEY`, `PHEMEX_API_SECRET`, `PHEMEX_CURRENCY`, `PHEMEX_SYMBOL` | `apiKey`, `apiSecret`, optional `currency` (default USD), optional `symbol` |
| `INDEPENDENT_RESERVE` | `INDEPENDENT_RESERVE_API_KEY`, `INDEPENDENT_RESERVE_API_SECRET` | `apiKey`, `apiSecret` |
| `PUBLIC` | `PUBLIC_API_KEY` | `apiKey` (personal secret token), optional `currency` (default USD) |
| `TASTYTRADE` | `TASTYTRADE_CLIENT_ID`, `TASTYTRADE_CLIENT_SECRET`, `TASTYTRADE_REFRESH_TOKEN` | `clientId`, `clientSecret`, `refreshToken` |
| `CAPITAL_COM` | `CAPITAL_COM_API_KEY`, `CAPITAL_COM_IDENTIFIER`, `CAPITAL_COM_PASSWORD`, `CAPITAL_COM_ENVIRONMENT` | `apiKey`, `identifier`, `password`, `environment` (`live` or `demo`) |
| `NDAX` | `NDAX_API_KEY`, `NDAX_API_SECRET`, `NDAX_PASSPHRASE` | `apiKey`, `apiSecret`, `passphrase` |
| `FREEDOM` | `FREEDOM_API_KEY`, `FREEDOM_API_SECRET` | `apiKey` (public key), `apiSecret` (private key) |
| `FIO` | `FIO_API_KEY` | `apiKey` (Fio API token) |
| `INDEXA` | `INDEXA_API_KEY` | `apiKey` (read-only personal token) |
| `DHAN` | `DHAN_ACCESS_TOKEN` | `accessToken` (from web.dhan.co) |
| `FYERS` | `FYERS_CLIENT_ID`, `FYERS_ACCESS_TOKEN` | `clientId` (individual app id), `accessToken` |
| `TRADEJINI` | `TRADEJINI_API_KEY`, `TRADEJINI_ACCESS_TOKEN` | `apiKey`, `accessToken` |
| `BITBANK` | `BITBANK_API_KEY`, `BITBANK_API_SECRET`, `BITBANK_PAIR` (optional) | `apiKey`, `apiSecret`, optional `pair` |
| `GMOCOIN` | `GMOCOIN_API_KEY`, `GMOCOIN_API_SECRET` | `apiKey`, `apiSecret` |
| `POCKETFUL` | `POCKETFUL_ACCESS_TOKEN`, `POCKETFUL_CLIENT_ID` | `accessToken`, `clientId` |
| `LUNO` | `LUNO_API_KEY`, `LUNO_API_SECRET` | `apiKey`, `apiSecret` |
| `BITSO` | `BITSO_API_KEY`, `BITSO_API_SECRET` | `apiKey`, `apiSecret` |
| `PARIBU` | `PARIBU_API_KEY`, `PARIBU_API_SECRET` | `apiKey`, `apiSecret` |
| `COINDCX` | `COINDCX_API_KEY`, `COINDCX_API_SECRET` | `apiKey`, `apiSecret` |
| `BTCTURK` | `BTCTURK_API_KEY`, `BTCTURK_API_SECRET` | `apiKey`, `apiSecret` (base64 secret) |
| `VALR` | `VALR_API_KEY`, `VALR_API_SECRET` | `apiKey`, `apiSecret` |
| `COINSPOT` | `COINSPOT_API_KEY`, `COINSPOT_API_SECRET` | `apiKey`, `apiSecret` (read-only key) |
| `BITPANDA` | `BITPANDA_API_KEY` | `apiKey` (account API key with balance and transaction scopes) |
| `REVOLUTX` | `REVOLUTX_API_KEY`, `REVOLUTX_PRIVATE_KEY` | `apiKey`, `privateKey` (Ed25519 PEM) |
| `ROBINHOOD_CRYPTO` | `ROBINHOOD_API_KEY`, `ROBINHOOD_PRIVATE_KEY` | `apiKey`, `privateKey` (Ed25519 PEM or base64 seed) |
| `MERCADO_BITCOIN` | `MERCADO_BITCOIN_API_KEY`, `MERCADO_BITCOIN_API_SECRET` | `apiKey` (client id), `apiSecret` (client secret) |
| `BITVAVO` | `BITVAVO_API_KEY`, `BITVAVO_API_SECRET` | `apiKey`, `apiSecret` |
| `STOXKART` | `STOXKART_API_KEY`, `STOXKART_ACCESS_TOKEN` | `apiKey`, `accessToken` (or `apiSecret` + `reqToken` to exchange) |
| `SMC` | `SMC_API_KEY`, `SMC_ACCESS_TOKEN` | `apiKey`, `accessToken` (or `apiSecret` + `reqToken` to exchange) |
| `TRADESMART` | `TRADESMART_APP_KEY`, `TRADESMART_APP_SECRET`, `TRADESMART_USER_ID`, `TRADESMART_ACCESS_TOKEN` | `apiKey`, `apiSecret`, `userId`, `accessToken` (or `code` to exchange) |
| `FUTURA` | `FUTURA_API_TOKEN` | `apiKey` (read-only token) |
| `HITBTC` | `HITBTC_API_KEY`, `HITBTC_API_SECRET`, `HITBTC_SYMBOL` (optional) | `apiKey`, `apiSecret`, optional `symbol` |
| `COINMATE` | `COINMATE_CLIENT_ID`, `COINMATE_PUBLIC_KEY`, `COINMATE_PRIVATE_KEY` | `clientId`, `publicKey`, `privateKey` |
| `COINEX` | `COINEX_API_KEY`, `COINEX_API_SECRET` | `apiKey`, `apiSecret` |
| `WHITEBIT` | `WHITEBIT_API_KEY`, `WHITEBIT_API_SECRET` | `apiKey`, `apiSecret` |
| `BITKUB` | `BITKUB_API_KEY`, `BITKUB_API_SECRET` | `apiKey`, `apiSecret` |
| `ALTCOINTRADER` | `ALTCOINTRADER_API_KEY`, `ALTCOINTRADER_API_SECRET` | `apiKey`, `apiSecret` |
| `SWYFTX` | `SWYFTX_API_KEY` | `apiKey` (API key, exchanged for a JWT) |
| `FIVEWEST` | `FIVEWEST_API_KEY`, `FIVEWEST_API_SECRET` | `apiKey`, `apiSecret` |
| `PIONEX` | `PIONEX_API_KEY`, `PIONEX_API_SECRET`, `PIONEX_SYMBOL` (optional) | `apiKey`, `apiSecret`, optional `symbol` |
| `TOOBIT` | `TOOBIT_API_KEY`, `TOOBIT_API_SECRET` | `apiKey`, `apiSecret` |
| `HASHKEY` | `HASHKEY_API_KEY`, `HASHKEY_API_SECRET` | `apiKey`, `apiSecret` |
| `CEXIO` | `CEXIO_API_KEY`, `CEXIO_API_SECRET`, `CEXIO_USER_ID` | `apiKey`, `apiSecret`, `userId` (CEX.IO username) |
| `BITMEX` | `BITMEX_API_KEY`, `BITMEX_API_SECRET` | `apiKey`, `apiSecret` |
| `DELTA` | `DELTA_API_KEY`, `DELTA_API_SECRET` | `apiKey`, `apiSecret` |
| `NOVADAX` | `NOVADAX_API_KEY`, `NOVADAX_API_SECRET` | `apiKey`, `apiSecret` |
| `MAX` | `MAX_API_KEY`, `MAX_API_SECRET` | `apiKey`, `apiSecret` |
| `ICRYPEX` | `ICRYPEX_API_KEY`, `ICRYPEX_API_SECRET` | `apiKey`, `apiSecret` (base64 secret) |
| `ZAIF` | `ZAIF_API_KEY`, `ZAIF_API_SECRET` | `apiKey`, `apiSecret` |
| `BITTRADE` | `BITTRADE_API_KEY`, `BITTRADE_API_SECRET`, `BITTRADE_SYMBOL` (optional), `BITTRADE_ACCOUNT_ID` (optional) | `apiKey`, `apiSecret`, optional `symbol`, `accountId` |
| `COINSPH` | `COINSPH_API_KEY`, `COINSPH_API_SECRET`, `COINSPH_TOKEN` (optional) | `apiKey`, `apiSecret`, optional `token` (asset for transaction history) |
| `BITOASIS` | `BITOASIS_API_TOKEN`, `BITOASIS_CURRENCY` (optional) | `token`, optional `currency` (asset for coin history) |
| `HOTCOIN` | `HOTCOIN_API_KEY`, `HOTCOIN_API_SECRET`, `HOTCOIN_SYMBOL` (optional) | `apiKey`, `apiSecret`, optional `symbol` |
| `COINW` | `COINW_API_KEY`, `COINW_API_SECRET`, `COINW_CURRENCY_PAIR` (optional) | `apiKey`, `apiSecret`, optional `currencyPair` or `symbol` |
| `BINGX` | `BINGX_API_KEY`, `BINGX_API_SECRET`, `BINGX_SYMBOL` (optional) | `apiKey`, `apiSecret`, optional `symbol` |
| `LATOKEN` | `LATOKEN_API_KEY`, `LATOKEN_API_SECRET` | `apiKey`, `apiSecret` |
| `BICONOMY` | `BICONOMY_API_KEY`, `BICONOMY_API_SECRET`, `BICONOMY_SYMBOL` (optional) | `apiKey`, `apiSecret`, optional `symbol` |
| `BIGONE` | `BIGONE_API_KEY`, `BIGONE_API_SECRET`, `BIGONE_SYMBOL` (optional) | `apiKey`, `apiSecret`, optional `symbol` |
| `WEEX` | `WEEX_API_KEY`, `WEEX_API_SECRET`, `WEEX_PASSPHRASE`, `WEEX_SYMBOL` (optional) | `apiKey`, `apiSecret`, `passphrase`, optional `symbol` |
| `UPBIT_SG` | `UPBIT_SG_API_KEY`, `UPBIT_SG_API_SECRET` | `apiKey`, `apiSecret` |
| `UPBIT_ID` | `UPBIT_ID_API_KEY`, `UPBIT_ID_API_SECRET` | `apiKey`, `apiSecret` |
| `UPBIT_TH` | `UPBIT_TH_API_KEY`, `UPBIT_TH_API_SECRET` | `apiKey`, `apiSecret` |
| `STARLING` | `STARLING_TOKEN` | `token` (personal access token) |
| `GIOTTUS` | `GIOTTUS_API_KEY`, `GIOTTUS_API_SECRET`, `GIOTTUS_SYMBOL` (optional) | `apiKey`, `apiSecret`, optional `symbol` |
| `AZBIT` | `AZBIT_API_KEY`, `AZBIT_API_SECRET`, `AZBIT_CURRENCY_PAIR` (optional) | `apiKey`, `apiSecret`, optional `currencyPair` or `symbol` |
| `BEQUANT` | `BEQUANT_API_KEY`, `BEQUANT_API_SECRET` | `apiKey`, `apiSecret` |
| `PI42` | `PI42_API_KEY`, `PI42_API_SECRET` | `apiKey`, `apiSecret` |
| `FAMEEX` | `FAMEEX_API_KEY`, `FAMEEX_API_SECRET`, `FAMEEX_SYMBOL` (optional) | `apiKey`, `apiSecret`, optional `symbol` |
| `ABCEX` | `ABCEX_API_KEY`, `ABCEX_API_SECRET` | `apiKey` (public key), `apiSecret` (secret key) |
| `PARADEX` | `PARADEX_TOKEN` | `token` (read-only API token) |
| `BEXC` | `BEXC_API_KEY`, `BEXC_API_SECRET` | `apiKey`, `apiSecret` |
| `WAZIRX` | `WAZIRX_API_KEY`, `WAZIRX_API_SECRET` | `apiKey`, `apiSecret` |
| `FOXBIT` | `FOXBIT_API_KEY`, `FOXBIT_API_SECRET`, `FOXBIT_CURRENCY` (optional) | `apiKey`, `apiSecret`, optional `currency` |
| `INDODAX` | `INDODAX_API_KEY`, `INDODAX_API_SECRET` | `apiKey`, `apiSecret` |
| `STRIKE` | `STRIKE_API_KEY` | `apiKey` (read scopes `partner.balances.read`, `partner.payout.read`, `partner.invoice.read`) |
| `BINANCE_US` | `BINANCE_US_API_KEY`, `BINANCE_US_API_SECRET` | `apiKey`, `apiSecret` |
| `XBO` | `XBO_API_KEY`, `XBO_API_SECRET` | `apiKey` (base64 secret), `apiSecret` |
| `KALSHI` | `KALSHI_API_KEY`, `KALSHI_PRIVATE_KEY` | `apiKey` (key ID), `privateKey` (Ed25519 or RSA PEM) |
| `HIBT` | `HIBT_API_KEY`, `HIBT_API_SECRET` | `apiKey`, `apiSecret` |
| `NONKYC` | `NONKYC_API_KEY`, `NONKYC_API_SECRET` | `apiKey`, `apiSecret` |
| `BITCOIN_DE` | `BITCOIN_DE_API_KEY`, `BITCOIN_DE_API_SECRET` | `apiKey`, `apiSecret` |
| `LCX` | `LCX_API_KEY`, `LCX_API_SECRET` | `apiKey`, `apiSecret` |
| `BIT2ME` | `BIT2ME_API_KEY`, `BIT2ME_API_SECRET` | `apiKey`, `apiSecret` |
| `COINJAR` | `COINJAR_ACCESS_TOKEN` | `accessToken` |
| `LONGBRIDGE` | `LONGBRIDGE_ACCESS_TOKEN` | `accessToken` |
| `DIGITALSURGE` | `DIGITALSURGE_API_KEY` | `apiKey` |
| `WALLBIT` | `WALLBIT_API_KEY` | `apiKey` |
| `GRVT` | `GRVT_API_KEY` | `apiKey` (optional `subAccountId`) |
| `OURBIT` | `OURBIT_API_KEY`, `OURBIT_API_SECRET` | `apiKey`, `apiSecret` |
| `GATETR` | `GATETR_API_KEY`, `GATETR_API_SECRET` | `apiKey`, `apiSecret` |
| `BRASILBITCOIN` | `BRASILBITCOIN_API_KEY`, `BRASILBITCOIN_API_SECRET` | `apiKey`, `apiSecret` |
| `ARIES` | `ARIES_CLIENT_ID`, `ARIES_CLIENT_SECRET` | `clientId`, `clientSecret` (read scopes only, never `order:execution`) |
| `PAYSERA` | `PAYSERA_ACCESS_TOKEN`, `PAYSERA_ACCOUNT_NUMBER` | `accessToken`, `accountNumber` (`EVP` + digits), optional `currency` |
| `BINANCE_TH` | `BINANCE_TH_API_KEY`, `BINANCE_TH_API_SECRET`, `BINANCE_TH_SYMBOL` (optional) | `apiKey`, `apiSecret`, optional `symbol`, `quoteCurrency` |
| `OKX_TR` | `OKX_TR_API_KEY`, `OKX_TR_API_SECRET`, `OKX_TR_PASSPHRASE` | `apiKey`, `apiSecret`, `passphrase` |
| `KUCOIN_TR` | `KUCOIN_TR_API_KEY`, `KUCOIN_TR_API_SECRET`, `KUCOIN_TR_PASSPHRASE`, `KUCOIN_TR_KEY_VERSION` (optional) | `apiKey`, `apiSecret`, `passphrase`, optional `keyVersion` |
| `BYBIT_TR` | `BYBIT_TR_API_KEY`, `BYBIT_TR_API_SECRET` | `apiKey`, `apiSecret` |
| `COINCATCH` | `COINCATCH_API_KEY`, `COINCATCH_API_SECRET`, `COINCATCH_PASSPHRASE` | `apiKey`, `apiSecret`, `passphrase` |
| `FMFW` | `FMFW_API_KEY`, `FMFW_API_SECRET` | `apiKey`, `apiSecret` |
| `YOBIT` | `YOBIT_API_KEY`, `YOBIT_API_SECRET` | `apiKey`, `apiSecret` (info-only key; trade/withdraw rights are rejected) |
| `EXTENDED` | `EXTENDED_API_KEY` | `apiKey` (per sub-account; never supply the Stark private key) |
| `LIGHTER` | `LIGHTER_ACCESS_TOKEN` | `accessToken` (`ro:` read-only token only) |
| `NOVIG` | `NOVIG_API_KEY_ID`, `NOVIG_PRIVATE_KEY` | `apiKeyId`, `privateKey` (PKCS#8 PEM, `management::read` key only) |

`CLEAR_PRIVATE_KEY` is the RSA private key generated in the Clear portal
(https://portal.clear.com.br/smart-trader-api). A PEM value with literal `\\n` escapes is accepted.

## Supported brokers

Every connector is read-only and never places orders, except where write is implemented (shown as `Yes` in the Write column).

OpenBroker ships **161 live read-only broker connectors plus a key-free `DEMO` connector**. Each broker
has one folder in `src/connectors/` and a 64x64 logo in `assets/icons/` (PNG, or SVG monogram for the day 23 additions). Connectors are
read-only: they never place orders.

### United States & Canada (10)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/ALPACA.png" width="64" height="64" alt="Alpaca"> | Alpaca | `ALPACA` | API key + secret | Yes | No | — |
| <img src="assets/icons/INTERACTIVE_BROKERS.png" width="64" height="64" alt="Interactive Brokers"> | Interactive Brokers | `INTERACTIVE_BROKERS` | Flex token + query id | Yes | No | — |
| <img src="assets/icons/MOOMOO.png" width="64" height="64" alt="moomoo"> | moomoo | `MOOMOO` | Access token | Yes | No | — |
| <img src="assets/icons/QUESTRADE.png" width="64" height="64" alt="Questrade"> | Questrade | `QUESTRADE` | OAuth refresh token | Yes | No | — |
| <img src="assets/icons/TRADESTATION.png" width="64" height="64" alt="TradeStation"> | TradeStation | `TRADESTATION` | OAuth access token | Yes | No | — |
| <img src="assets/icons/TRADIER.png" width="64" height="64" alt="Tradier"> | Tradier | `TRADIER` | OAuth access token | Yes | No | — |
| <img src="assets/icons/WEBULL.png" width="64" height="64" alt="Webull"> | Webull | `WEBULL` | App key + secret + access token | Yes | No | — |
| <img src="assets/icons/PUBLIC.png" width="64" height="64" alt="Public.com"> | Public.com | `PUBLIC` | Personal secret token | Yes | No | — |
| <img src="assets/icons/TASTYTRADE.png" width="64" height="64" alt="tastytrade"> | tastytrade | `TASTYTRADE` | OAuth2 personal app (read scope) | Yes | No | — |
| <img src="assets/icons/NDAX.png" width="64" height="64" alt="NDAX"> | NDAX | `NDAX` | API key + secret + passphrase | Yes | No | — |

### United Kingdom & Europe (7)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/ETORO.png" width="64" height="64" alt="eToro"> | eToro | `ETORO` | API key + user key | Yes | Yes | [docs](https://api-portal.etoro.com/) |
| <img src="assets/icons/TRADING212.png" width="64" height="64" alt="Trading 212"> | Trading 212 | `TRADING212` | API key + secret | Yes | Yes | [docs](https://t212public-api-docs.redoc.ly/) |
| <img src="assets/icons/IG.png" width="64" height="64" alt="IG"> | IG | `IG` | API key + login (self-serve session tokens) | Yes | Yes | [docs](https://labs.ig.com/rest-trading-api-guide.html) |
| <img src="assets/icons/CAPITAL_COM.png" width="64" height="64" alt="Capital.com"> | Capital.com | `CAPITAL_COM` | API key + login (session tokens) | Yes | Yes | [docs](https://open-api.capital.com/) |
| <img src="assets/icons/FREEDOM.png" width="64" height="64" alt="Freedom24"> | Freedom24 | `FREEDOM` | Public key + private key (HMAC-SHA256) | Yes | Yes | [docs](https://freedom24.com/tradernet-api) |
| <img src="assets/icons/FIO.png" width="64" height="64" alt="Fio banka"> | Fio banka | `FIO` | Internetbanking API token (account monitoring) | Yes | No | [docs](https://www.fio.cz/bankovni-sluzby/api-bankovnictvi) |
| <img src="assets/icons/INDEXA.png" width="64" height="64" alt="Indexa Capital"> | Indexa Capital | `INDEXA` | Read-only personal token (GET only) | Yes | No | [docs](https://indexacapital.com/en/api-rest-v1) |

### Global / multi-region (2)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/TIGER.png" width="64" height="64" alt="Tiger Brokers"> | Tiger Brokers | `TIGER` | OAuth client credentials + Tiger UID | Yes | Yes | [docs](https://enterprise-docs.itigerup.com/reference/overview) |
| <img src="assets/icons/OANDA.png" width="64" height="64" alt="OANDA"> | OANDA | `OANDA` | Personal API token | Yes | Yes | [docs](https://developer.oanda.com/rest-live-v20/introduction/) |

### Global crypto exchanges (28) — checked list in [docs/BROKER-CHECK-SHEET.md](docs/BROKER-CHECK-SHEET.md)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/BINANCE.png" width="64" height="64" alt="Binance"> | Binance | `BINANCE` | API key + secret | Yes | Yes | [docs](https://developers.binance.com/en/docs/products/spot/rest-api) |
| <img src="assets/icons/COINBASE.png" width="64" height="64" alt="Coinbase"> | Coinbase | `COINBASE` | API key name + private key | Yes | Yes | [docs](https://docs.cdp.coinbase.com/) |
| <img src="assets/icons/KRAKEN.png" width="64" height="64" alt="Kraken"> | Kraken | `KRAKEN` | API key + private key | Yes | Yes | [docs](https://docs.kraken.com/exchange/guides/rest/api-keys) |
| <img src="assets/icons/OKX.png" width="64" height="64" alt="OKX"> | OKX | `OKX` | API key + secret + passphrase | Yes | Yes | [docs](https://www.okx.com/docs-v5/en/) |
| <img src="assets/icons/BYBIT.png" width="64" height="64" alt="Bybit"> | Bybit | `BYBIT` | API key + secret | Yes | Yes | [docs](https://bybit-exchange.github.io/docs/v5/intro) |
| <img src="assets/icons/BITFLYER.png" width="64" height="64" alt="bitFlyer"> | bitFlyer | `BITFLYER` | API key + secret | Yes | Yes | [docs](https://lightning.bitflyer.com/docs) |
| <img src="assets/icons/GEMINI.png" width="64" height="64" alt="Gemini"> | Gemini | `GEMINI` | API key + secret | Yes | Yes | [docs](https://docs.gemini.com/rest-api/) |
| <img src="assets/icons/BTC_MARKETS.png" width="64" height="64" alt="BTC Markets"> | BTC Markets | `BTC_MARKETS` | API key + secret | Yes | Yes | [docs](https://docs.btcmarkets.net/) |
| <img src="assets/icons/BITSTAMP.png" width="64" height="64" alt="Bitstamp"> | Bitstamp | `BITSTAMP` | API key + secret | Yes | Yes | [docs](https://www.bitstamp.net/api/) |
| <img src="assets/icons/BITFINEX.png" width="64" height="64" alt="Bitfinex"> | Bitfinex | `BITFINEX` | API key + secret | Yes | Yes | [docs](https://docs.bitfinex.com/docs) |
| <img src="assets/icons/KUCOIN.png" width="64" height="64" alt="KuCoin"> | KuCoin | `KUCOIN` | API key + secret + passphrase | Yes | Yes | [docs](https://www.kucoin.com/docs/beginners/introduction) |
| <img src="assets/icons/GATEIO.png" width="64" height="64" alt="Gate.io"> | Gate.io | `GATEIO` | API key + secret | Yes | Yes | [docs](https://www.gate.io/docs/developers/apiv4/en/) |
| <img src="assets/icons/CRYPTO_COM.png" width="64" height="64" alt="Crypto.com Exchange"> | Crypto.com Exchange | `CRYPTO_COM` | API key + secret | Yes | Yes | [docs](https://exchange-docs.crypto.com/exchange/v1/rest-ws/index.html) |
| <img src="assets/icons/BITGET.png" width="64" height="64" alt="Bitget"> | Bitget | `BITGET` | API key + secret + passphrase | Yes | Yes | [docs](https://www.bitget.com/api-doc/common/intro) |
| <img src="assets/icons/MEXC.png" width="64" height="64" alt="MEXC"> | MEXC | `MEXC` | API key + secret | Yes | Yes | [docs](https://www.mexc.com/api-docs/spot-v3/overview) |
| <img src="assets/icons/HTX.png" width="64" height="64" alt="HTX"> | HTX | `HTX` | API key + secret | Yes | Yes | [docs](https://www.htx.com/en-us/opend/newApiPages/) |
| <img src="assets/icons/UPBIT.png" width="64" height="64" alt="Upbit"> | Upbit | `UPBIT` | API key + secret (JWT) | Yes | Yes | [docs](https://docs.upbit.com/) |
| <img src="assets/icons/BITHUMB.png" width="64" height="64" alt="Bithumb"> | Bithumb | `BITHUMB` | API key + secret (JWT) | Yes | Yes | [docs](https://apidocs.bithumb.com/) |
| <img src="assets/icons/COINONE.png" width="64" height="64" alt="Coinone"> | Coinone | `COINONE` | API key + secret | Yes | Yes | [docs](https://docs.coinone.co.kr/) |
| <img src="assets/icons/KORBIT.png" width="64" height="64" alt="Korbit"> | Korbit (Digital X) | `KORBIT` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://docs.korbit.co.kr/) |
| <img src="assets/icons/COINCHECK.png" width="64" height="64" alt="Coincheck"> | Coincheck | `COINCHECK` | API key + secret | Yes | Yes | [docs](https://coincheck.com/documents/exchange/api) |
| <img src="assets/icons/BACKPACK.png" width="64" height="64" alt="Backpack"> | Backpack Exchange | `BACKPACK` | API key + Ed25519 secret | Yes | Yes | [docs](https://docs.backpack.exchange/) |
| <img src="assets/icons/DERIBIT.png" width="64" height="64" alt="Deribit"> | Deribit | `DERIBIT` | OAuth2 client credentials (read scopes) | Yes | Yes | [docs](https://docs.deribit.com/) |
| <img src="assets/icons/BITMART.png" width="64" height="64" alt="BitMart"> | BitMart | `BITMART` | API key + secret + optional memo | Yes | Yes | [docs](https://developer-pro.bitmart.com/en/) |
| <img src="assets/icons/LBANK.png" width="64" height="64" alt="LBank"> | LBank | `LBANK` | API key + secret | Yes | Yes | [docs](https://www.lbank.com/apidocs/guides/integration) |
| <img src="assets/icons/XT.png" width="64" height="64" alt="XT"> | XT | `XT` | API key + secret | Yes | Yes | [docs](https://doc.xt.com/) |
| <img src="assets/icons/PHEMEX.png" width="64" height="64" alt="Phemex"> | Phemex | `PHEMEX` | API key + secret | Yes | Yes | [docs](https://phemex-docs.github.io/) |
| <img src="assets/icons/INDEPENDENT_RESERVE.png" width="64" height="64" alt="Independent Reserve"> | Independent Reserve | `INDEPENDENT_RESERVE` | API key + secret | Yes | Yes | [docs](https://www.independentreserve.com/API) |

Some exchanges require a symbol or currency for history queries: MEXC, HTX, Korbit, Phemex and XT use the optional `symbol` credential, Coinone uses optional `quoteCurrency` and `targetCurrency` for completed orders, and Phemex uses optional `currency` for the contract account. Without the optional field, `getTransactions` for symbol-scoped endpoints returns an empty list. All crypto connectors are read-only and never call order endpoints. Batch 3 notes: `FREEDOM` and `INDEXA` return an empty transaction list because their official docs publish no transaction-history endpoint or schema; `FIO` is a bank-account API, so it returns no securities positions. `PUBLIC` balances use the reported portfolio `cash`, `buyingPower`, position value sum and `totalAccountValue`; `tastytrade` uses the OAuth2 `refresh_token` grant with a personal app and the `read` scope. Batch 4 notes: `DHAN` reads `/holdings`, `/positions`, `/fundlimit` and `/ledger`; `FYERS` reads `/profile`, `/funds`, `/holdings` and `/positions` and returns an empty transaction list because the ledger request shape is not stated on its public page; `TRADEJINI` reads `/api/oms/limits`, `/holdings` and `/positions` and returns an empty transaction list because trades report a time of day without a date; `BITBANK` reads `/user/assets` and `/user/spot/trade_history`; `GMOCOIN` reads `/v1/account/assets` and `/v1/latestExecutions`. Checked lists are in [docs/BROKER-CHECK-SHEET.md](docs/BROKER-CHECK-SHEET.md).

### India (6)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/UPSTOX.png" width="64" height="64" alt="Upstox"> | Upstox | `UPSTOX` | OAuth access token | Yes | Yes | [docs](https://upstox.com/developer/api-documentation/) |
| <img src="assets/icons/ZERODHA.png" width="64" height="64" alt="Zerodha"> | Zerodha | `ZERODHA` | API key + access token | Yes | Yes | [docs](https://kite.trade/docs/connect/v3/) |
| <img src="assets/icons/ANGEL_ONE.png" width="64" height="64" alt="Angel One"> | Angel One | `ANGEL_ONE` | SmartAPI key + client login (password and TOTP) | Yes | Yes | [docs](https://smartapi.angelone.in/docs) |
| <img src="assets/icons/DHAN.png" width="64" height="64" alt="Dhan"> | Dhan | `DHAN` | Self-serve access token from web.dhan.co | Yes | Yes | [docs](https://dhanhq.co/docs/v2/) |
| <img src="assets/icons/FYERS.png" width="64" height="64" alt="FYERS"> | FYERS | `FYERS` | Individual app id + daily access token | Yes | Yes | [docs](https://fyers.in/api-docs/v3/api/) |
| <img src="assets/icons/TRADEJINI.png" width="64" height="64" alt="Tradejini"> | Tradejini | `TRADEJINI` | Individual app key + access token (static IP whitelist) | Yes | Yes | [docs](https://developer.tradejini.com/docs) |

### Asia-Pacific (3)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/KIWOOM.png" width="64" height="64" alt="Kiwoom Securities"> | Kiwoom Securities | `KIWOOM` | App key + secret (OAuth token) | Yes | Yes | [docs](https://openapi.kiwoom.com/guide/apiguide?dummyVal=0) |
| <img src="assets/icons/BITBANK.png" width="64" height="64" alt="bitbank"> | bitbank (Japan) | `BITBANK` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://github.com/bitbankinc/bitbank-api-docs/blob/master/rest-api.md) |
| <img src="assets/icons/GMOCOIN.png" width="64" height="64" alt="GMO Coin"> | GMO Coin (Japan) | `GMOCOIN` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://api.coin.z.com/docs/en) |

### Brazil / South America (2)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/CLEAR.png" width="64" height="64" alt="Clear (XP)"> | Clear (XP) | `CLEAR` | API key + secret + RSA private key (request body signing) | Yes | Yes | [docs](https://devs.clear.com.br/) |
| <img src="assets/icons/PPI.png" width="64" height="64" alt="PPI"> | PPI (Portfolio Personal Inversiones) | `PPI` | API key + secret + client credentials (Bearer token) | Yes | Yes | [docs](https://itatppi.github.io/ppi-official-api-docs/api/documentacionRest/) |

The Clear connector uses the official Smart Trader API (https://devs.clear.com.br/). It reads B3
variable income custody positions and average cost, guarantees (collateral) and order history.
Every REST request is signed with the customer's RSA private key (`BODY_SIGNATURE`, RSA-SHA256,
PKCS#1 v1.5, base64). It does not implement or call any order sending, replacement or cancellation
endpoint. The API has no cash balance or market price endpoint, so `cash` is `'0'`, `price` and
`marketValue` are `null`, and `buyingPower` maps `AvailableCollateral` per module; each of these
fields carries a `fieldNotes` explanation. Live testing needs a funded Clear account and the
customer's own keys from the Clear portal (https://portal.clear.com.br/smart-trader-api).

### Demo (1)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/DEMO.png" width="64" height="64" alt="Demo"> | Demo | `DEMO` | none | Yes | No | — |

### Batches 3 and 4

The check sheet records every India and Asia-Pacific name checked on day 4 (37 and 40 names). Built connectors: `DHAN`, `FYERS`, `TRADEJINI`, `BITBANK`, `GMOCOIN`. Blocked names stay out of the code until their access is self-serve.

### Day 5 additions (8)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/POCKETFUL.png" width="64" height="64" alt="Pocketful"> | Pocketful | `POCKETFUL` | API portal access token + client id | Yes | Yes | [docs](https://api.pocketful.in/) |
| <img src="assets/icons/LUNO.png" width="64" height="64" alt="Luno"> | Luno | `LUNO` | API key + secret (Basic auth) | Yes | Yes | [docs](https://www.luno.com/developers/api) |
| <img src="assets/icons/BITSO.png" width="64" height="64" alt="Bitso"> | Bitso | `BITSO` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://docs.bitso.com/bitso-api/docs/get-account-balance) |
| <img src="assets/icons/PARIBU.png" width="64" height="64" alt="Paribu"> | Paribu | `PARIBU` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://docs.paribu.com/api/getting-started/obtaining-api-keys) |
| <img src="assets/icons/COINDCX.png" width="64" height="64" alt="CoinDCX"> | CoinDCX | `COINDCX` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://docs.coindcx.com/) |
| <img src="assets/icons/BTCTURK.png" width="64" height="64" alt="BtcTurk"> | BtcTurk | `BTCTURK` | API key + base64 secret (HMAC-SHA256) | Yes | Yes | [docs](https://global.btcturk.com/apidoc/general-information) |
| <img src="assets/icons/VALR.png" width="64" height="64" alt="VALR"> | VALR | `VALR` | API key + secret (HMAC-SHA512) | Yes | Yes | [docs](https://docs.valr.com/) |
| <img src="assets/icons/COINSPOT.png" width="64" height="64" alt="CoinSpot"> | CoinSpot | `COINSPOT` | Read-only API key + secret (HMAC-SHA512) | Yes | Yes | [docs](https://www.coinspot.com.au/v2/api) |

Day 5 notes: `POCKETFUL` reads `/api/v2/funds/view`, `/api/v1/holdings`, `/api/v1/positions` and `/api/v1/trades`; `LUNO` uses Basic auth on `/api/1/balance` and `/api/1/transactions`; `BITSO` signs `/api/v3/balance/` and `/api/v3/user_trades/`; `PARIBU` reads `/user/assets` and `/trades/history`; `COINDCX` posts signed JSON to `/exchange/v1/users/balances` and `/exchange/v1/orders/trade_history`; `BTCTURK` reads `/api/v1/users/balances` and `/api/v1/users/transactions/trade`; `VALR` reads `/v1/account/balances` and returns an empty transaction list because the public page does not show the account trade-history schema; `COINSPOT` posts to read-only `/my/balances` and `/my/transactions`.

### Day 6 additions (12)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/BITPANDA.png" width="64" height="64" alt="Bitpanda"> | Bitpanda | `BITPANDA` | API key (`x-api-key`) | Yes | Yes | [docs](https://docs.public.bitpanda.com/) |
| <img src="assets/icons/REVOLUTX.png" width="64" height="64" alt="Revolut X"> | Revolut X | `REVOLUTX` | API key + Ed25519 key pair | Yes | Yes | [docs](https://developer.revolut.com/docs/guides/crypto-exchange/get-started/create-an-api-key) |
| <img src="assets/icons/ROBINHOOD_CRYPTO.png" width="64" height="64" alt="Robinhood Crypto"> | Robinhood Crypto | `ROBINHOOD_CRYPTO` | API key + Ed25519 key pair | Yes | Yes | [docs](https://docs.robinhood.com/crypto/trading) |
| <img src="assets/icons/MERCADO_BITCOIN.png" width="64" height="64" alt="Mercado Bitcoin"> | Mercado Bitcoin | `MERCADO_BITCOIN` | API key id + secret (OAuth2 client credentials) | Yes | Yes | [docs](https://api.mercadobitcoin.net/api/v4/docs) |
| <img src="assets/icons/BITVAVO.png" width="64" height="64" alt="Bitvavo"> | Bitvavo | `BITVAVO` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://docs.bitvavo.com/docs/rest-api/introduction) |
| <img src="assets/icons/STOXKART.png" width="64" height="64" alt="Stoxkart"> | Stoxkart | `STOXKART` | API key + access token (or req token exchange) | Yes | Yes | [docs](https://developers.stoxkart.com/api-documentation) |
| <img src="assets/icons/SMC.png" width="64" height="64" alt="SMC Global"> | SMC Global (ACE) | `SMC` | API key + access token (or req token exchange) | Yes | Yes | [docs](https://smcaceapi.smctradeonline.com/api-documentation) |
| <img src="assets/icons/TRADESMART.png" width="64" height="64" alt="TradeSmart"> | TradeSmart | `TRADESMART` | App key + app secret + user id + OAuth access token | Yes | Yes | [docs](https://apidocs.tradesmartonline.in/v2) |
| <img src="assets/icons/FUTURA.png" width="64" height="64" alt="Futura Broker"> | Futura Broker | `FUTURA` | No (API is read-only) | Yes | No | [docs](https://developers.futurabroker.com/en/docs/api) |
| <img src="assets/icons/HITBTC.png" width="64" height="64" alt="HitBTC"> | HitBTC | `HITBTC` | API key + secret (Basic auth) | Yes | Yes | [docs](https://api.hitbtc.com/) |
| <img src="assets/icons/COINMATE.png" width="64" height="64" alt="Coinmate"> | Coinmate | `COINMATE` | Client id + public key + private key (HMAC-SHA256) | Yes | Yes | [docs](https://docs.coinmate.io/) |
| <img src="assets/icons/COINEX.png" width="64" height="64" alt="CoinEx"> | CoinEx | `COINEX` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://docs.coinex.com/api/v2) |

### Day 16 additions (1)

| | Broker | Region | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/STRIKE.png" width="64" height="64" alt="Strike"> | Strike | United States & Canada | `STRIKE` | API key (bearer) | Yes | No | [docs](https://docs.strike.me/) |

Day 16 notes: `STRIKE` sends the API key as a bearer token and signs nothing. It reads `/v1/balances`, `/v1/payouts` and `/v1/invoices?status=PAID`. Create a key in the Strike Dashboard with the read scopes `partner.balances.read`, `partner.payout.read` and `partner.invoice.read`.

### Day 22 additions (9)

| | Broker | Region | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/BIT2ME.png" width="64" height="64" alt="Bit2Me"> | Bit2Me | Europe | `BIT2ME` | API key + secret (HMAC-SHA512) | Yes | No | [docs](https://api.bit2me.com/docs/wallet/rest-overview) |
| <img src="assets/icons/COINJAR.png" width="64" height="64" alt="CoinJar"> | CoinJar Exchange | Asia-Pacific | `COINJAR` | Bearer token | Yes | No | [docs](https://docs.exchange.coinjar.com/reference/getting-started-trading-api) |
| <img src="assets/icons/LONGBRIDGE.png" width="64" height="64" alt="Longbridge"> | Longbridge | Asia-Pacific | `LONGBRIDGE` | OAuth 2.0 Bearer token (`account.read`, `trade.read`) | Yes | No | [docs](https://open.longbridge.com/docs/getting-started) |
| <img src="assets/icons/DIGITALSURGE.png" width="64" height="64" alt="Digital Surge"> | Digital Surge | Asia-Pacific | `DIGITALSURGE` | Bearer API key (read-only choice) | Yes | No | [docs](https://digitalsurge.com.au/docs/guides/authentication) |
| <img src="assets/icons/WALLBIT.png" width="64" height="64" alt="Wallbit"> | Wallbit | Latin America | `WALLBIT` | API key (agent `read` permission) | Yes | No | [docs](https://developer.wallbit.io/docs/quickstart) |
| <img src="assets/icons/GRVT.png" width="64" height="64" alt="GRVT"> | GRVT | Global crypto exchanges | `GRVT` | API key (View permission) | Yes | No | [docs](https://api-docs.grvt.io/api_setup/) |
| <img src="assets/icons/OURBIT.png" width="64" height="64" alt="Ourbit"> | Ourbit | Global crypto exchanges | `OURBIT` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://www.ourbit.com/support/articles/17827791513175) |
| <img src="assets/icons/GATETR.png" width="64" height="64" alt="Gate TR"> | Gate TR | Global crypto exchanges | `GATETR` | API key + secret (HMAC-SHA512) | Yes | No | [docs](https://www.gate.tr/docs/developers/apiv4/) |
| <img src="assets/icons/BRASILBITCOIN.png" width="64" height="64" alt="Brasil Bitcoin"> | Brasil Bitcoin | Brazil / South America | `BRASILBITCOIN` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://brasilbitcoin.com.br/api/docs/) |

Day 22 notes: `BIT2ME` sends `x-api-key`, `x-nonce` and `api-signature` (Base64 HMAC-SHA512 of the SHA256 of `nonce:pathWithQuery`) and reads `/v1/wallet/pocket` and `/v3/wallet/transaction`; create a key with Read permission. `COINJAR` uses `Authorization: Bearer <token>` and reads `/accounts`, `/fills` and `/transfers`; create a read-scope key in Settings → API Keys. `LONGBRIDGE` uses a self-serve OAuth 2.0 token with `account.read` and `trade.read` and reads `/v1/asset/account`, `/v1/asset/stock`, `/v1/asset/cashflow` and `/v1/trade/execution/history`. `DIGITALSURGE` uses `Authorization: Bearer <key>` and reads `/api/private/balances/` and `/api/private/wallet/all-transactions/`; choose read-only when creating the key. `WALLBIT` sends `X-API-Key` and reads `/api/public/v1/balance/checking` and `/api/public/v1/transactions`; create an agent with `read` permission. `GRVT` logs in at `POST https://edge.grvt.io/auth/api_key/login`, then sends the `gravity` cookie and `X-Grvt-Account-Id` to `/full/v1/account_summary`, `/full/v1/positions`, `/full/v1/fill_history`, `/full/v1/deposit_history` and `/full/v1/withdrawal_history`; the key needs only View permission. `OURBIT` sends `X-OURBIT-APIKEY` and an HMAC-SHA256 signed query, and reads `/api/v3/account`, `/api/v3/capital/deposit/hisrec`, `/api/v3/capital/withdraw/history` (and `/api/v3/myTrades` when a symbol is supplied); create a read-only key. `GATETR` is the separate Gate TR exchange (`https://api.gate.tr`) with Gate v4 signing and reads `/api/v4/spot/accounts` and `/api/v4/spot/my_trades`; set the spot group to read-only. `BRASILBITCOIN` sends `X-API-KEY` and `SIGNATURE` (HMAC-SHA256 of the exact query string) and reads `/api/v2/getUserBalances`, `/getUserCryptoDeposits`, `/getUserCryptoWithdraws`, `/getUserFiatDeposits`, `/getUserFiatWithdraws` and `/getUserTrades`; read endpoints need only an active key.

### Day 23 additions (12)

| | Broker | Region | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/ARIES.svg" width="64" height="64" alt="Aries"> | Aries | United States & Canada | `ARIES` | OAuth2 client credentials (read scopes) | Yes | No | [docs](https://www.aries.com/docs/api-reference/oauth2/client-credentials) |
| <img src="assets/icons/PAYSERA.svg" width="64" height="64" alt="Paysera"> | Paysera | United Kingdom & Europe | `PAYSERA` | Personal access token (Bearer) | Yes | No | [docs](https://developers.paysera.com/guides/personal-access-token) |
| <img src="assets/icons/BINANCE_TH.svg" width="64" height="64" alt="Binance TH"> | Binance TH | Asia-Pacific | `BINANCE_TH` | API key + secret (HMAC-SHA256, Read-only) | Yes | No | [docs](https://www.binance.th/api-docs/en/) |
| <img src="assets/icons/OKX_TR.svg" width="64" height="64" alt="OKX TR"> | OKX TR | Global crypto exchanges | `OKX_TR` | API key + secret + passphrase (Read) | Yes | No | [docs](https://tr.okx.com/docs-v5/en/) |
| <img src="assets/icons/KUCOIN_TR.svg" width="64" height="64" alt="KuCoin TR"> | KuCoin TR | Global crypto exchanges | `KUCOIN_TR` | API key + secret + passphrase (General) | Yes | No | [docs](https://www.kucoin.tr/docs/rest/account/basic-info/get-account-list-spot-margin-trade_hf) |
| <img src="assets/icons/BYBIT_TR.svg" width="64" height="64" alt="Bybit TR"> | Bybit TR | Global crypto exchanges | `BYBIT_TR` | API key + secret (HMAC-SHA256, Read-Only) | Yes | No | [docs](https://bybit-exchange.github.io/docs/v5/guide) |
| <img src="assets/icons/COINCATCH.svg" width="64" height="64" alt="CoinCatch"> | CoinCatch | Global crypto exchanges | `COINCATCH` | API key + secret + passphrase (Read-Only) | Yes | No | [docs](https://coincatch.github.io/github.io/en/spot/) |
| <img src="assets/icons/FMFW.svg" width="64" height="64" alt="FMFW.io"> | FMFW.io | Global crypto exchanges | `FMFW` | API key + secret (Basic auth) | Yes | No | [docs](https://api.fmfw.io/) |
| <img src="assets/icons/YOBIT.svg" width="64" height="64" alt="YoBit"> | YoBit | Global crypto exchanges | `YOBIT` | API key + secret (HMAC-SHA512, info only) | Yes | No | [docs](https://yobit.net/en/api) |
| <img src="assets/icons/EXTENDED.svg" width="64" height="64" alt="Extended"> | Extended | Global crypto exchanges | `EXTENDED` | API key (`X-Api-Key`, read-only) | Yes | No | [docs](https://api.docs.extended.exchange/) |
| <img src="assets/icons/LIGHTER.svg" width="64" height="64" alt="Lighter"> | Lighter | Global crypto exchanges | `LIGHTER` | Read-only token (`ro:`) | Yes | No | [docs](https://docs.lighter.xyz/developers/integration-guides/api-keys) |
| <img src="assets/icons/NOVIG.svg" width="64" height="64" alt="Novig"> | Novig | United States & Canada | `NOVIG` | Signed API key (`management::read`) | Yes | No | [docs](https://docs.novig.com/api/api-keys) |

Day 23 notes: `ARIES` exchanges the personal-token client credentials at `POST /v1/oauth2/token` (token re-exchanged per call, never stored) and reads `/v2/users/me/accounts`, `/v2/accounts/{id}/balance`, `/v1/accounts/{id}/positions` and `/v2/accounts/{id}/orders/history`; create the client with only `account:information`, `position:information` and `order:information`, never `order:execution`. There is no cash-activity endpoint, so transactions are executed orders only (90-day history cap; deposits, withdrawals and dividends are not included). `PAYSERA` sends the personal access token as a bearer token and reads the account full-balance and statements endpoints; the account number (`EVP` + digits) is a credential because PATs have no list-accounts endpoint, and statements are rate-limited to about 1 request/minute/account. `BINANCE_TH` is the separate Thai exchange (`https://api.binance.th`, Read-only scope) and reads `/api/v1/accountV2`, deposit/withdraw history, and `/api/v1/userTrades` when a `symbol` credential is supplied. `OKX_TR` uses the Turkey host `https://tr.okx.com` with a Read-permission key and reads `/api/v5/account/balance` and spot fills history (last 3 months). `KUCOIN_TR` uses `https://api.kucoin.tr` with a General-permission key (not Spot Trading/Transfer) and reads `/api/v1/accounts`, HF ledgers (3-day window) and withdrawals; deposits are not returned. `BYBIT_TR` uses `https://api.bybit.tr` with a Read-Only key and reads unified wallet balance, funding balance and the transaction log (7-day window per query). `COINCATCH` signs with `ACCESS-KEY/SIGN/TIMESTAMP/PASSPHRASE` (Read-Only permission only) and reads spot assets and bills. `FMFW` uses Basic auth with only the "Orderbook, History, Trading balance" right (wallet balance also needs "Payment information"; a 403 there is tolerated and noted) and reads spot/wallet balances and spot trade history. `YOBIT` posts signed form requests to `/tapi/` (`getInfo`, `TradeHistory`) and rejects keys with trade or withdraw rights — create an info-only key. `EXTENDED` sends `X-Api-Key` only (the Stark private key is the write credential and is rejected if supplied) and reads balance, positions, trades and asset operations. `LIGHTER` accepts only `ro:` read-only tokens (trading keys and expired tokens are rejected) and reads account, positions and trade/deposit/withdraw/transfer history. `NOVIG` accepts only `management::read` keys (scope is verified and over-privileged keys are rejected), signs requests with the Ed25519/P-256 private key, and reads subaccount balances, positions, fills and ledger transactions; Novig location checks (restricted states, VPN/proxy/Tor) can return HTTP 451. Day 23 icons are SVG monograms rather than PNG logos.

### Day 18 additions (4)

| | Broker | Region | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/HIBT.png" width="64" height="64" alt="Hibt"> | Hibt | Global crypto exchanges | `HIBT` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://apidoc.hibt.co/hibt-openapi-en) |
| <img src="assets/icons/NONKYC.png" width="64" height="64" alt="NonKYC"> | NonKYC | Global crypto exchanges | `NONKYC` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://api.nonkyc.io/) |
| <img src="assets/icons/BITCOIN_DE.png" width="64" height="64" alt="Bitcoin.de"> | Bitcoin.de | Europe | `BITCOIN_DE` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://www.bitcoin.de/de/api/tapi/doc) |
| <img src="assets/icons/LCX.png" width="64" height="64" alt="LCX"> | LCX | Europe | `LCX` | API key + secret (HMAC-SHA256, base64) | Yes | No | [docs](https://docs.lcx.com/) |

Day 18 notes: `HIBT` posts form-urlencoded requests to `https://api.hibt0.com/user-open-api` and sends `X-ACCESS-KEY`, `X-TIMESTAMP` and `X-SIGNATURE`; the signature is HMAC-SHA256 hex over the ASCII-sorted parameters including `reqTime` and `timestamp`. It reads `/v1/account/balance` and `/v1/account/bill`. Create a key in the app API management and give it query permission only. `NONKYC` sends `X-API-KEY`, `X-API-NONCE` and `X-API-SIGN`; the signature is HMAC-SHA256 hex over `apiKey + fullUrl + body + nonce`. It reads `/api/v2/balances`, `/api/v2/getdeposits`, `/api/v2/getwithdrawals` and `/api/v2/account/trades`. In Account → API enable Read only. `BITCOIN_DE` sends `X-API-KEY`, `X-API-NONCE` and `X-API-SIGNATURE`; the signature is HMAC-SHA256 hex over `GET#<fullUrl>#<apiKey>#<nonce>#d41d8cd98f00b204e9800998ecf8427e`. It reads `/v4/account` and `/v4/trades`. In 'mein Bitcoin.de' → 'Trading-API' restrict the key to reading account information. `LCX` sends `x-access-key`, `x-access-sign` and `x-access-timestamp`; the signature is Base64 HMAC-SHA256 over `GET` + endpoint + `{}`. It reads `/api/balances` and `/api/uHistory`. The LCX FAQ says to create an API key and select Read and/or Write; choose Read.

### Day 17 additions (3)

| | Broker | Region | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/BINANCE_US.png" width="64" height="64" alt="Binance.US"> | Binance.US | United States | `BINANCE_US` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://docs.binance.us/) |
| <img src="assets/icons/XBO.png" width="64" height="64" alt="XBO"> | XBO | Global crypto exchanges | `XBO` | API key + base64 secret (HMAC-SHA256) | Yes | No | [docs](https://docs.xbo.com/) |
| <img src="assets/icons/KALSHI.png" width="64" height="64" alt="Kalshi"> | Kalshi | United States | `KALSHI` | API key ID + private key (Ed25519 or RSA-PSS) | Yes | No | [docs](https://docs.kalshi.com/) |

Day 17 notes: `BINANCE_US` signs its query string with HMAC-SHA256 and sends `X-MBX-APIKEY`; it reads `/api/v3/account`, `/sapi/v1/capital/deposit/hisrec` and `/sapi/v1/capital/withdraw/history`. API keys are created in API Management and need reading access only. `XBO` signs `timestamp + GET + path + base64(sha256(body))` with HMAC-SHA256 using the base64-decoded secret and sends `XBO-API-KEY`, `XBO-API-SIGN` and `XBO-API-TIMESTAMP`; it reads `/v1/wallet/accounts`, `/v1/transactions` and `/v1/fiat/transactions`. Client Area API Hub keys can be created with Custom permissions and Read alone is enough. `KALSHI` signs `timestamp + GET + /trade-api/v2 + path` with the private key (Ed25519 or RSA-PSS SHA-256) and sends `KALSHI-ACCESS-KEY`, `KALSHI-ACCESS-SIGNATURE` and `KALSHI-ACCESS-TIMESTAMP`; it reads `/portfolio/balance`, `/portfolio/positions`, `/portfolio/fills` and `/portfolio/credit_history` from the read host. Create a self-serve key with only read scopes, for example `read::portfolio_balance`.

### Day 15 additions (3)

| | Broker | Region | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/WAZIRX.png" width="64" height="64" alt="WazirX"> | WazirX | India | `WAZIRX` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://docs.wazirx.com/) |
| <img src="assets/icons/FOXBIT.png" width="64" height="64" alt="Foxbit"> | Foxbit | Latin America | `FOXBIT` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://docs.foxbit.com.br/rest/v3/) |
| <img src="assets/icons/INDODAX.png" width="64" height="64" alt="Indodax"> | Indodax | Southeast Asia | `INDODAX` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://github.com/btcid/indodax-official-api-docs) |

Day 15 notes: `WAZIRX` signs the query string with HMAC-SHA256 and sends `X-Api-Key`; it reads `/sapi/v1/account`, `/sapi/v2/funds` (spot and futures wallets), `/sapi/v1/crypto/withdraws` and `/sapi/v1/asset/transfer` (spot to futures and futures to spot). New WazirX keys are read-only by default. `FOXBIT` signs `timestamp` + `GET` + path + raw query with HMAC-SHA256 and sends `X-FB-ACCESS-KEY`, `X-FB-ACCESS-TIMESTAMP` and `X-FB-ACCESS-SIGNATURE`; it reads `/rest/v3/accounts` and `/rest/v3/accounts/{currency}/transactions` (the optional `currency` credential selects the asset for movements). `INDODAX` uses the Trade API v2 with HMAC-SHA256 query signing and `X-APIKEY` and `Sign` headers; it reads `/api/v2/account`, `/api/v2/capital/deposit/hisrec` and `/api/v2/capital/withdraw/history`, and keys can be created self-serve with the Reading (View Only) permission.

### Day 13 additions (8)

| | Broker | Region | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/GIOTTUS.png" width="64" height="64" alt="Giottus"> | Giottus | India | `GIOTTUS` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://api.giottus.com) |
| <img src="assets/icons/AZBIT.png" width="64" height="64" alt="Azbit"> | Azbit | Global crypto exchanges | `AZBIT` | API public key + private key (HMAC-SHA256) | Yes | No | [docs](https://data.azbit.com/docs) |
| <img src="assets/icons/BEQUANT.png" width="64" height="64" alt="Bequant"> | Bequant | Global crypto exchanges | `BEQUANT` | API key + secret (Basic auth) | Yes | No | [docs](https://api.bequant.io/) |
| <img src="assets/icons/PI42.png" width="64" height="64" alt="Pi42"> | Pi42 | India | `PI42` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://docs.pi42.com/) |
| <img src="assets/icons/FAMEEX.png" width="64" height="64" alt="FameEX"> | FameEX | Global crypto exchanges | `FAMEEX` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://fameexdocs.github.io/docs-v1/en/) |
| <img src="assets/icons/ABCEX.png" width="64" height="64" alt="ABCEX"> | ABCEX | Global crypto exchanges | `ABCEX` | API public key + secret key (HMAC-SHA256) | Yes | No | [docs](https://abcex.readme.io/reference/intro) |
| <img src="assets/icons/PARADEX.png" width="64" height="64" alt="Paradex"> | Paradex | Global crypto exchanges | `PARADEX` | Read-only API token (Bearer) | Yes | No | [docs](https://docs.paradex.trade/docs/trading/api-authentication) |
| <img src="assets/icons/BEXC.png" width="64" height="64" alt="ByteExchange"> | ByteExchange | Global crypto exchanges | `BEXC` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://bexc.io/help/api-getting-started) |

Day 13 notes: `GIOTTUS` signs a sorted query string (including `timestamp` and `recvWindow`) with HMAC-SHA256 and sends `X-GIOTTUS-APIKEY`; it reads `/api/v1/wallet` and `/api/v1/spot/trades` (trades need the optional `symbol`). `AZBIT` signs the public key, the exact URL and an optional timestamp with HMAC-SHA256 and sends `API-PublicKey`, `API-Signature` and `API-Timestamp`; it reads `/api/wallets/balances` and `/api/user/deals` (keys with the User info right are read only; the optional `currencyPair` filters deals). `BEQUANT` uses Basic auth with an API key and secret; it merges `/api/3/spot/balance`, `/api/3/wallet/balance` and `/api/3/futures/balance` and reads `/api/3/wallet/transactions` (a key right can be missing for one of the balance groups; the connector still returns the groups it can read). `PI42` signs the query string with HMAC-SHA256 and sends `api-key` and `signature` headers; it reads `/v1/wallet/futures-wallet/details`, `/v1/wallet/funding-wallet/details`, `/v1/positions/OPEN` and `/v1/user-data/trade-history`, and keys without trade permission can read them. `FAMEEX` signs `timestamp` + `GET` + path and query with HMAC-SHA256 and sends `X-CH-APIKEY`, `X-CH-TS` and `X-CH-SIGN`; it reads `/sapi/v1/account/balance` and `/sapi/v1/myTrades` (trades need the optional `symbol`). `ABCEX` signs `timestamp` + newline + method + newline + path and query with HMAC-SHA256 and sends `X-API-Key`, `X-API-Timestamp` and `X-API-Signature`; it reads the account overview and `/api/v1/wallet/transactions/list/my`; keys can be set to Reading level per category. `PARADEX` uses a read-only token from Key Management in the `Authorization: Bearer` header and reads `/v1/balance`, `/v1/positions` and `/v1/fills`. `BEXC` (ByteExchange) signs `timestamp` + `GET` + full path and query with HMAC-SHA256 and sends `X-BEXC-API-KEY`, `X-BEXC-TIMESTAMP` and `X-BEXC-SIGNATURE`; it reads `/wallet/balances` and `/order/history`, and keys can be created with the Read Only permission.

### Day 12 additions (8)

| | Broker | Region | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/LATOKEN.png" width="64" height="64" alt="LATOKEN"> | LATOKEN | Global crypto exchanges | `LATOKEN` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://api.latoken.com/doc/v2) |
| <img src="assets/icons/BICONOMY.png" width="64" height="64" alt="Biconomy"> | Biconomy | Global crypto exchanges | `BICONOMY` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://github.com/BiconomyOfficial/APIDocs) |
| <img src="assets/icons/BIGONE.png" width="64" height="64" alt="BigONE"> | BigONE | Global crypto exchanges | `BIGONE` | API key + secret (per-request JWT HS256) | Yes | No | [docs](https://open.big.one/docs) |
| <img src="assets/icons/WEEX.png" width="64" height="64" alt="WEEX"> | WEEX | Global crypto exchanges | `WEEX` | API key + secret + passphrase (HMAC-SHA256) | Yes | No | [docs](https://www.weex.com/api-doc/products/spot/QuickStart/GeneralInformation) |
| <img src="assets/icons/UPBIT_SG.png" width="64" height="64" alt="Upbit Singapore"> | Upbit Singapore | Asia-Pacific | `UPBIT_SG` | API key + secret (JWT HS256) | Yes | No | [docs](https://global-docs.upbit.com/) |
| <img src="assets/icons/UPBIT_ID.png" width="64" height="64" alt="Upbit Indonesia"> | Upbit Indonesia | Asia-Pacific | `UPBIT_ID` | API key + secret (JWT HS256) | Yes | No | [docs](https://global-docs.upbit.com/) |
| <img src="assets/icons/UPBIT_TH.png" width="64" height="64" alt="Upbit Thailand"> | Upbit Thailand | Asia-Pacific | `UPBIT_TH` | API key + secret (JWT HS256) | Yes | No | [docs](https://global-docs.upbit.com/) |
| <img src="assets/icons/STARLING.png" width="64" height="64" alt="Starling Bank"> | Starling Bank | United Kingdom & Europe | `STARLING` | Personal access token (Bearer) | Yes | No | [docs](https://developer.starlingbank.com/docs) |

Day 12 notes: `LATOKEN` signs `GET` + path + query string with HMAC-SHA256 and reads `/v2/auth/account` (balances) and `/v2/auth/trade`; it maps the currency UUIDs through the public `/v2/currency` list. `BICONOMY` signs ASCII-sorted query parameters plus `timestamp` with HMAC-SHA256 and reads `/api/v3/account/assets` and `/api/v3/trade/myTrades` (the optional `symbol` filters trades; keys can be limited to `asset.read` and `spot.read`). `BIGONE` mints a per-request HS256 JWT (`type: OpenAPIV2`, `sub`, nanosecond `nonce`) and reads `/viewer/accounts`, `/viewer/deposits` and `/viewer/withdrawals`; trade history uses `/viewer/trades` when the optional `symbol` (asset pair) is set. `WEEX` signs `timestamp` + `GET` + path + query with HMAC-SHA256 in base64 and reads spot `/api/v3/account` and `/api/v3/myTrades` (new keys default to Read Only). `UPBIT_SG`, `UPBIT_ID` and `UPBIT_TH` use the Upbit Global API with the same JWT HS256 flow as `UPBIT` and their own regional hosts `sg-api.upbit.com`, `api.upbit.co.id` and `th-api.upbit.com`. `STARLING` uses a personal access token with read scopes and reads `/api/v2/accounts`, `/api/v2/accounts/{accountUid}/balance` and `/api/v2/feed/account/{accountUid}/category/{categoryUid}/paginated-transactions`; amounts are converted from minor units, and `getPositions` returns `[]` because bank accounts hold no securities.

### Day 11 additions (6)

| | Broker | Region | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/BITTRADE.png" width="64" height="64" alt="BitTrade"> | BitTrade | Japan | `BITTRADE` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://api-doc.bittrade.co.jp/) |
| <img src="assets/icons/COINSPH.png" width="64" height="64" alt="Coins.ph"> | Coins.ph | Philippines | `COINSPH` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://docs.coins.ph/rest-api/) |
| <img src="assets/icons/BITOASIS.png" width="64" height="64" alt="BitOasis"> | BitOasis | UAE / Middle East | `BITOASIS` | Bearer API token | Yes | No | [docs](https://api.bitoasis.net/doc) |
| <img src="assets/icons/HOTCOIN.png" width="64" height="64" alt="Hotcoin"> | Hotcoin | Global crypto exchanges | `HOTCOIN` | Access key + secret key (HMAC-SHA256) | Yes | No | [docs](https://www.hotcoin.com/en_US/docs) |
| <img src="assets/icons/COINW.png" width="64" height="64" alt="CoinW"> | CoinW | Global crypto exchanges | `COINW` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://www.coinw.com/api-doc/en/spot-trading/account/get-spot-account-balance) |
| <img src="assets/icons/BINGX.png" width="64" height="64" alt="BingX"> | BingX | Global crypto exchanges | `BINGX` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://developers.bingx.com/api-docs?id=apikey-create&view=docs) |

Day 11 notes: `BITTRADE` signs Huobi-style queries (`GET` + host + path + sorted encoded params) with HMAC-SHA256 and reads `/v1/account/accounts` and `/v1/account/accounts/{account-id}/balance`; trade history uses `/v1/order/matchresults` and needs the optional `symbol` credential. `COINSPH` signs the query string with HMAC-SHA256 and reads `/openapi/v1/account`; transaction history uses `/openapi/v1/asset/transaction/history` and needs the optional `token` credential. `BITOASIS` uses `Authorization: Bearer` and reads `/exchange/balances`, `/exchange/fiat-deposits` and `/exchange/fiat-withdrawals`; coin history uses `/exchange/coin-deposits/{currency}` and `/exchange/coin-withdrawals/{currency}` when the optional `currency` credential is set. `HOTCOIN` signs Huobi-style queries with HMAC-SHA256 and reads `/v1/balance` and `/v1/order/matchresults` (trade history needs the optional `symbol` credential). `COINW` signs sorted command parameters with HMAC-SHA256 and reads `POST /api/v1/private?command=returnBalances`; trade history uses `command=returnUTradeHistory` and needs the optional `currencyPair` or `symbol` credential. `BINGX` signs ASCII-sorted query parameters with HMAC-SHA256 and reads `/openApi/spot/v1/account/balance` and `/openApi/spot/v1/trade/myTrades` (fills need the optional `symbol` credential).

### Day 10 additions (6)

| | Broker | Region | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/BITRUE.png" width="64" height="64" alt="Bitrue"> | Bitrue | Global crypto exchanges | `BITRUE` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://github.com/Bitrue-exchange/Spot-official-api-docs) |
| <img src="assets/icons/CRYPTOMKT.png" width="64" height="64" alt="CryptoMarket (Notbank)"> | CryptoMarket (Notbank) | Latin America | `CRYPTOMKT` | API key + secret (HS256 HMAC-SHA256) | Yes | No | [docs](https://api.exchange.cryptomkt.com/) |
| <img src="assets/icons/GOPAX.png" width="64" height="64" alt="Gopax"> | Gopax | Asia-Pacific | `GOPAX` | API key + base64 secret (HMAC-SHA512) | Yes | No | [docs](https://gopax.github.io/API/index.en.html) |
| <img src="assets/icons/WOOX.png" width="64" height="64" alt="WOO X"> | WOO X | Global crypto exchanges | `WOOX` | API key + secret (HMAC-SHA256) | Yes | No | [docs](https://developer.woox.io/api-reference/guide) |
| <img src="assets/icons/BITUNIX.png" width="64" height="64" alt="Bitunix"> | Bitunix | Global crypto exchanges | `BITUNIX` | API key + secret + nonce (double SHA-256) | Yes | No | [docs](https://www.bitunix.com/api-docs) |
| <img src="assets/icons/COINTR.png" width="64" height="64" alt="CoinTR"> | CoinTR | Turkey | `COINTR` | API key + secret + passphrase (HMAC-SHA256) | Yes | No | [docs](https://www.cointr.com/api-doc/common/quick-start) |

Day 10 notes: `BITRUE` signs `recvWindow` / `timestamp` query strings with HMAC-SHA256 and reads `/api/v1/account` and `/api/v2/myTrades` (trade history needs the optional `symbol` credential); `CRYPTOMKT` uses an `HS256` bearer header over the full `/api/3` path and reads `/wallet/balance`, `/spot/balance`, `/spot/history/trade` and `/wallet/transactions`; `GOPAX` signs `t` + timestamp + method + path with base64 HMAC-SHA512 and reads `/balances`, `/trades` and `/deposit-withdrawal-status`; `WOOX` signs `x-api-timestamp` + method + path + query with HMAC-SHA256 and reads `/v3/asset/balances`, `/v3/positions` and `/v3/trade/transactionHistory`; `BITUNIX` sorts query keys, hashes twice with SHA-256 and reads `/api/v1/futures/account`, `/api/v1/futures/position/get_pending_positions` and `/api/v1/futures/trade/get_history_trades`; `COINTR` signs the sorted query string with base64 HMAC-SHA256 and reads `/api/v2/spot/account/info`, `/api/v2/spot/account/assets` and `/api/v2/spot/trade/fills` (fills need the optional `symbol` credential).

### Day 9 additions (8)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/BITOPRO.png" width="64" height="64" alt="BitoPro"> | BitoPro | `BITOPRO` | API key + secret + account email (HMAC-SHA384) | Yes | Yes | [docs](https://github.com/bitoex/bitopro-official-api-docs) |
| <img src="assets/icons/BTSE.png" width="64" height="64" alt="BTSE"> | BTSE | `BTSE` | API key + secret (HMAC-SHA384) | Yes | Yes | [docs](https://docs.btse.com/authentication) |
| <img src="assets/icons/BLOFIN.png" width="64" height="64" alt="BloFin"> | BloFin | `BLOFIN` | API key + secret + passphrase (HMAC-SHA256) | Yes | Yes | [docs](https://docs.blofin.com/) |
| <img src="assets/icons/ZEBPAY.png" width="64" height="64" alt="ZebPay"> | ZebPay | `ZEBPAY` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://github.com/zebpay/zebpay-api-references) |
| <img src="assets/icons/RIPIO.png" width="64" height="64" alt="Ripio"> | Ripio | `RIPIO` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://apidocs.ripio.com/static/api/overview) |
| <img src="assets/icons/BUDA.png" width="64" height="64" alt="Buda"> | Buda | `BUDA` | API key + secret (HMAC-SHA384) | Yes | Yes | [docs](http://api.buda.com/en) |
| <img src="assets/icons/DEEPCOIN.png" width="64" height="64" alt="DeepCoin"> | DeepCoin | `DEEPCOIN` | API key + secret + passphrase (HMAC-SHA256) | Yes | Yes | [docs](https://www.deepcoin.com/docs/authentication) |
| <img src="assets/icons/OKJ.png" width="64" height="64" alt="OKJ"> | OKJ | `OKJ` | API key + secret + passphrase (HMAC-SHA256) | Yes | Yes | [docs](https://dev.okj.com/apidoc/v5) |

Day 9 notes: `BITOPRO` signs a base64 `{identity, nonce}` payload with `X-BITOPRO-SIGNATURE` and reads `/accounts/balance` and `/orders/trades/{pair}` (trade history needs the optional `pair` credential); `BTSE` signs `request-nonce` / `request-sign` with HMAC-SHA384 and reads `/public-api/wallet/v1/user/assets`, `/public-api/wallet/v1/user/walletHistory` and `/futures/api/v3/trade/positions`; `BLOFIN` signs `ACCESS-KEY` / `ACCESS-SIGN` / `ACCESS-TIMESTAMP` / `ACCESS-NONCE` / `ACCESS-PASSPHRASE` and reads `/api/v1/asset/balances`, `/api/v1/account/balance`, `/api/v1/account/positions` and `/api/v1/asset/bills`; `ZEBPAY` signs the timestamped query string with `x-auth-signature` and reads `/api/v2/account/balance` and `/api/v2/ex/orders` (order history needs the optional `symbol` credential); `RIPIO` signs `timestamp` / `signature` headers and reads `/wallet/balance/` and `/wallet/transactions/`; `BUDA` signs `X-SBTC-*` headers with HMAC-SHA384 and reads `/api/v2/balances` and `/api/v2/markets/<market>/orders` (order history needs the optional `market` credential); `DEEPCOIN` signs `DC-ACCESS-*` headers and reads `/deepcoin/account/balances`, `/deepcoin/account/positions` and `/deepcoin/trade/orders-history`; `OKJ` (formerly OKCoin Japan) signs `OK-ACCESS-*` headers and reads `/api/v5/account/balance`, `/api/v5/account/positions` and `/api/v5/account/bills-archive`.

### Day 8 additions (6)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/BITMEX.png" width="64" height="64" alt="BitMEX"> | BitMEX | `BITMEX` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://docs.bitmex.com/api-explorer/bitmex-api) |
| <img src="assets/icons/DELTA.png" width="64" height="64" alt="Delta Exchange"> | Delta Exchange | `DELTA` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://docs.delta.exchange/) |
| <img src="assets/icons/NOVADAX.png" width="64" height="64" alt="NovaDAX"> | NovaDAX | `NOVADAX` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://doc.novadax.com/en-US) |
| <img src="assets/icons/MAX.png" width="64" height="64" alt="MAX Exchange"> | MAX Exchange | `MAX` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://max.maicoin.com/documents/api) |
| <img src="assets/icons/ICRYPEX.png" width="64" height="64" alt="ICRYPEX"> | ICRYPEX | `ICRYPEX` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://github.com/icrypex-com/apidoc) |
| <img src="assets/icons/ZAIF.png" width="64" height="64" alt="Zaif"> | Zaif | `ZAIF` | API key + secret (HMAC-SHA512) | Yes | Yes | [docs](https://zaif-api-document.readthedocs.io/ja/latest/TradingAPI.html) |

Day 8 notes: `BITMEX` signs `api-key` / `api-expires` / `api-signature` and reads `/api/v1/user/margin`, `/api/v1/position` and `/api/v1/user/walletHistory` (XBt satoshis are converted to BTC); `DELTA` signs `api-key` / `timestamp` / `signature` and reads `/v2/wallet/balances`, `/v2/positions/margined` and `/v2/wallet/transactions`; `NOVADAX` signs `X-Nova-*` headers and reads `/v1/account/getBalance` and `/v1/orders/fills`; `MAX` signs base64 `X-MAX-PAYLOAD` with `X-MAX-SIGNATURE` and reads `/api/v3/wallet/spot/accounts`, `/trades`, `/deposits` and `/withdrawals`; `ICRYPEX` signs base64 `ICX-SIGN` with `ICX-TS` and reads `/sapi/v1/wallet` and `/sapi/v1/trades`; `ZAIF` posts the signed form (`key` / `sign` headers) to `/tapi` with `get_info` and `trade_history`.

### Day 7 additions (9)

| | Broker | Id | Auth | Read | Write | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/icons/WHITEBIT.png" width="64" height="64" alt="WhiteBIT"> | WhiteBIT | `WHITEBIT` | API key + secret (HMAC-SHA512) | Yes | Yes | [docs](https://docs.whitebit.com/api-reference/authentication) |
| <img src="assets/icons/BITKUB.png" width="64" height="64" alt="Bitkub"> | Bitkub | `BITKUB` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://github.com/bitkub/bitkub-official-api-docs/blob/master/rest-v4.md) |
| <img src="assets/icons/ALTCOINTRADER.png" width="64" height="64" alt="AltCoinTrader"> | AltCoinTrader | `ALTCOINTRADER` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://docs.altcointrader.co.za/) |
| <img src="assets/icons/SWYFTX.png" width="64" height="64" alt="Swyftx"> | Swyftx | `SWYFTX` | API key exchanged for a JWT | Yes | Yes | [docs](https://docs.swyftx.com.au/) |
| <img src="assets/icons/FIVEWEST.png" width="64" height="64" alt="FiveWest"> | FiveWest | `FIVEWEST` | API key + secret exchanged for a bearer token | Yes | Yes | [docs](https://docs.fivewest.co.za/api-authentication/authentication) |
| <img src="assets/icons/PIONEX.png" width="64" height="64" alt="Pionex"> | Pionex | `PIONEX` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://www.pionex.com/docs/api-docs/trade-api/general-info/authentication) |
| <img src="assets/icons/TOOBIT.png" width="64" height="64" alt="Toobit"> | Toobit | `TOOBIT` | API key + secret (HMAC-SHA256) | Yes | Yes | [docs](https://api-docs.toobit.com/api/basic-information.html) |
| <img src="assets/icons/HASHKEY.png" width="64" height="64" alt="HashKey Exchange"> | HashKey Exchange | `HASHKEY` | API key + secret (HMAC-SHA256, read-only key) | Yes | Yes | [docs](https://docs.hashkey.com/glb/en/restapi/get-started) |
| <img src="assets/icons/CEXIO.png" width="64" height="64" alt="CEX.IO"> | CEX.IO | `CEXIO` | API key + secret + username (HMAC-SHA256) | Yes | Yes | [docs](https://cex.io/rest-api) |

Day 7 notes: `WHITEBIT` posts signed JSON to `/api/v4/main-account/balance` and `/api/v4/main-account/history`; `BITKUB` reads `/api/v4/wallet/balances`, `/api/v4/crypto/deposits` and `/api/v4/crypto/withdraws`; `ALTCOINTRADER` reads `/balances` and `/trades` with its documented `X-API-KEY` / `X-TIMESTAMP` / `X-SIGNATURE` headers; `SWYFTX` exchanges the API key at `/auth/refresh/` for a JWT and reads `/user/balance/`, `/history/deposit/` and `/history/withdraw/` (balance rows carry a numeric assetId); `FIVEWEST` exchanges the key at `/profile/api/v1/auth/token` and reads `/wallet/api/v1/balance`, `/deposits` and `/withdrawal_request`; `PIONEX` reads `/api/v1/account/balances` and `/api/v1/trade/fills` (fills need the optional `symbol` credential); `TOOBIT` reads `/api/v1/futures/balance`, `/api/v1/futures/positions` and `/api/v2/account/balance-flow`; `HASHKEY` reads `/api/v1/account` and `/api/v1/account/trades`; `CEXIO` posts the legacy signed form to `/balance/` and `/get_my_transaction_history/`.

Day 6 notes: `BITPANDA` reads `/v1/portfolio` and `/v1/operations` with read scopes; `REVOLUTX` signs `X-Revx-*` headers with Ed25519 and reads `/api/1.0/balances` and `/api/1.0/transactions`; `ROBINHOOD_CRYPTO` accepts a PEM Ed25519 key or base64 seed and reads `/api/v2/crypto/trading/accounts/`, `/holdings/` and `/orders/`; `MERCADO_BITCOIN` exchanges API key credentials at `/oauth2/token` and reads `/api/v4/accounts` and `/api/v4/accounts/{id}/balances` (its public docs publish no private transaction-history schema, so `getTransactions` returns `[]`); `BITVAVO` signs `Bitvavo-Access-*` headers and reads `/v2/balance` and `/v2/account/history`; `STOXKART`, `SMC` and `TRADESMART` follow the documented Indian portal flows; `FUTURA` reads `/account/balance` and `/trades` and has no open-position endpoint; `HITBTC` reads `/api/3/wallet/balance` and `/api/3/spot/history/trade`; `COINMATE` reads `/api/balances` and `/api/transactionHistory`; `COINEX` reads `/v2/assets/spot/balance`, `/v2/assets/deposit-history` and `/v2/assets/withdraw`.

### Brokers held back

The earlier draft of this repository listed 153 connectors. A connector audit found that only the
brokers above have a verified, official, documented, read-only API and a working connector.
The remaining entries were placeholder stubs (some with fixed `0`/`[]` responses and invented
endpoints) and were removed. Do not add a broker back until its official documentation and a
passing mocked test exist. Clear itself was previously an empty stub and is now implemented.

## Add a broker

1. Confirm the broker has an official, documented, read-only API that issues the customer their
   own keys or OAuth token. No scraping, no unofficial portals, no reverse-engineered private
   endpoints. Do not add order endpoints or order sending.
2. Create `src/connectors/<id>/index.ts` with a class that implements `Connector`:
   - `metadata` with `id`, `name`, `version`, `authType`, `capabilities: { read: true, write: false }`,
     `documentationUrl` and `icon: 'assets/icons/<ID>.png'`.
   - `connect` validates and normalises credentials (never logs them).
   - Read methods call `requestJson(http, request, BROKER_ID, sensitiveValues)` and map responses
     with the helpers in `src/connectors/util.ts`. Use `notes()` for derived or missing fields.
3. Add `test/<id>.test.ts` using `MockHttpClient` and `jsonBody` from `test/helpers.ts`. Cover
   metadata, connect validation, each read method, auth/permission/rate-limit errors and that
   credentials never leak into errors.
4. Add a 64x64 PNG logo at `assets/icons/<ID>.png` (official site favicon or logo; a monogram
   only when the broker has no obtainable logo).
5. Register the connector in `src/connectors/index.ts`, export it from `src/index.ts`, and add a
   row to the supported-broker table above under its region.
6. Run `npm test` and `npm run typecheck`.

## Tests, build and licence

```bash
npm install          # runs prepare -> build
npm test             # builds and runs node --test dist/test/*.test.js
npm run typecheck
npm run example      # key-free DEMO sync
```

The package is [MIT licensed](LICENSE). No credentials, user data or internal URLs are committed.

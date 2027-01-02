# Broker connector check sheet

Running sheet for the daily connector check. The rule is strict:

- Official, documented, self-serve API that a user can use with their own API key and secret, or OAuth.
- Read-only access is enough: accounts, balances, positions or holdings, transactions where available.
- No scraping, no private or undocumented endpoints, no MCP-only services, no partner or B2B approval deals, no order placement, no paid plan required.

A broker that cannot be confirmed as self-serve and safe is recorded as blocked with the reason. No stubs are added.

## Tally (end of day 23)

| Group | Checked | Pass | Fail | Built | Still queued to build |
| --- | --- | --- | --- | --- | --- |
| Built before day 1 (15 brokers + `DEMO`) | 16 | 16 | 0 | 16 | 0 |
| Jay's chosen six (day 1) | 6 | 6 | 0 | 6 | 0 |
| Crypto list, 26 named exchanges (day 1-2) | 26 | 25 | 1 | 25 | 0 |
| US/Canada list (day 3) | 5 | 3 | 2 | 3 | 0 |
| UK/Europe list (day 3) | 19 | 4 | 15 | 4 | 0 |
| India list (day 4) | 37 | 7 | 30 | 7 | 0 |
| Asia-Pacific list (day 4) | 40 | 2 | 38 | 2 | 0 |
| Old crypto / digital asset candidates (day 5) | 18 | 7 | 11 | 8 | 0 |
| New global candidates (day 5) | 18 | 4 | 14 | 3 | 0 |
| Latin America `IOL` recheck (day 5) | 1 | 0 | 1 | 0 | 0 |
| New global candidates (day 6, after day 7 resolution of the queue) | 30 | 13 | 17 | 5 | 0 |
| Day 7 queued builds (names already counted in day 6) | — | — | — | 8 | — |
| New global candidates (day 7) | 6 | 1 | 5 | 1 | 0 |
| New global candidates (day 8) | 10 | 6 | 4 | 6 | 0 |
| New global candidates (day 9) | 8 | 8 | 0 | 8 | 0 |
| New global candidates (day 10) | 6 | 6 | 0 | 6 | 0 |
| New global candidates (day 11) | 33 | 6 | 27 | 6 | 0 |
| New global candidates (day 12) | 48 | 8 | 40 | 8 | 0 |
| New global candidates (day 13) | 48 | 8 | 40 | 8 | 0 |
| Day 15 recheck (3 earlier fails now pass) | — | 3 | -3 | 3 | — |
| New global candidates (day 15) | 8 | 0 | 8 | 0 | 0 |
| New global candidates (day 16) | 9 | 1 | 8 | 1 | 0 |
| New global candidates (day 17) | 11 | 3 | 8 | 3 | 0 |
| New global candidates (day 18) | 21 | 3 | 18 | 3 | 0 |
| Day 18 recheck (`LCX` earlier fail now passes) | — | 1 | -1 | 1 | — |
| New global candidates (day 22) | 7 | 2 | 5 | 2 | 0 |
| Day 22 rechecks (7 earlier fails now pass) | — | 7 | -7 | 7 | — |
| New global candidates (day 23) | 225 | 12 | 213 | 12 | 0 |
| **Total checked** | **656** | **162** | **494** | **162** | **0** |

Note on the day 6 row: the 14 queued passes from day 6 were resolved on day 7. 8 are built and 6 moved to fail, so the day 6 row now shows 13 pass and 17 fail (19 pass minus 6, 11 fail plus 6). The 8 builds show in the next row and do not add to the checked count. The total is 216 checked after day 6 plus 6 new global candidates on day 7 = 222 checked; pass = 88 built, fail = 134, built = 88 (`DEMO` + 87 live read-only connectors), queued = 0.

Built connectors now: 88 (`DEMO` + 87 live read-only connectors). Day 1 added 11 connectors (6 chosen brokers and 5 crypto exchanges). Day 2 added the other 20 crypto exchanges. Day 3 added 7 (US/Canada and UK/Europe). Day 4 added 5 (`DHAN`, `FYERS`, `TRADEJINI`, `BITBANK`, `GMOCOIN`). Day 5 added 8 (`POCKETFUL`, `LUNO`, `BITSO`, `PARIBU`, `COINDCX`, `BTCTURK`, `VALR`, `COINSPOT`) and moved `ALICEBLUE`, `FIRSTOCK` and `IOL` from pass to fail. Day 6 built 12: `STOXKART`, `SMC`, `TRADESMART`, `BITPANDA`, `REVOLUTX`, `ROBINHOOD_CRYPTO`, `MERCADO_BITCOIN`, `BITVAVO`, `FUTURA`, `HITBTC`, `COINMATE`, `COINEX`; moved `ZEBU`, `DEFINEDGE`, `EXNESS`, `COMDIRECT`, `QUIDAX` and `FOXBIT` to fail with reasons below. Day 7 built 9: `WHITEBIT`, `BITKUB`, `ALTCOINTRADER`, `SWYFTX`, `FIVEWEST`, `CEXIO`, `PIONEX`, `TOOBIT` (8 from the day 6 queue) and `HASHKEY` (new candidate); moved `COINSTASH`, `SAHI`, `KOINKOIN`, `BINGX`, `POLONIEX` and `COINW` from pass to fail.

Day 8 added 6 built connectors (`BITMEX`, `DELTA`, `NOVADAX`, `MAX`, `ICRYPEX`, `ZAIF`) and recorded 4 new failures (`ASCENDEX`, `WISE`, `FXCM`, `BITCOIN_DE`). Built connectors now: 94 (`DEMO` + 93 live read-only connectors).

Day 9 added 8 built connectors (`BITOPRO`, `BTSE`, `BLOFIN`, `ZEBPAY`, `RIPIO`, `BUDA`, `DEEPCOIN`, `OKJ`), re-checked the day 8 blocked names (all stay blocked) and swept 28 more countries (A–B block before British Indian Ocean Territory; only Argentina passed, through Ripio, already counted above). Built connectors now: 102 (`DEMO` + 101 live read-only connectors).

Day 10 added 6 built connectors (`BITRUE`, `CRYPTOMKT`, `GOPAX`, `WOOX`, `BITUNIX`, `COINTR`), re-checked the day 8 blocked names (all stay blocked) and swept 30 remaining territories and special regions (all failed). Built connectors now: 108 (`DEMO` + 107 live read-only connectors).

Day 11 added 6 built connectors (`BITTRADE`, `COINSPH`, `BITOASIS`, `HOTCOIN`, `COINW`, `BINGX`) from a wider global pool. `COINW` and `BINGX` were previously recorded as fail on day 7 and now pass after the public docs confirmed read-only default keys and the read endpoints and fields. Built connectors now: 114 (`DEMO` + 113 live read-only connectors).

Day 12 added 8 built connectors (`LATOKEN`, `BICONOMY`, `BIGONE`, `WEEX`, `UPBIT_SG`, `UPBIT_ID`, `UPBIT_TH`, `STARLING`) from a wider global pool of 48 candidates. Built connectors now: 122 (`DEMO` + 121 live read-only connectors).

Day 13 added 8 built connectors (`GIOTTUS`, `AZBIT`, `BEQUANT`, `PI42`, `FAMEEX`, `ABCEX`, `PARADEX`, `BEXC`) from a wider global pool of 48 candidates. Built connectors now: 130 (`DEMO` + 129 live read-only connectors).

Day 15 added 3 built connectors (`WAZIRX`, `FOXBIT`, `INDODAX`) after rechecking earlier blocked names and checked 8 new candidates. Built connectors now: 133 (`DEMO` + 132 live read-only connectors).

Day 16 added 1 built connector (`STRIKE`) and checked 9 new candidates (7 named, Deriv and BuyUcoin); 8 failed. Built connectors now: 134 (`DEMO` + 133 live read-only connectors).

Day 17 added 3 built connectors (`BINANCE_US`, `XBO`, `KALSHI`) and checked 11 new candidates plus a Bitexen recheck. Built connectors now: 137 (`DEMO` + 136 live read-only connectors).

Day 18 added 4 built connectors (`HIBT`, `NONKYC`, `BITCOIN_DE`, `LCX`). `LCX` was earlier recorded as fail and is moved to pass: its official FAQ confirms API keys are created self-serve with a Read and/or Write choice. Day 18 checked 21 new candidates (3 pass, 18 fail), rechecked `LCX` (fail to pass), `FUTU`, `POLONIEX` and `EXMO` (stay fail). Built connectors now: 141 (`DEMO` + 140 live read-only connectors).

Day 23 checked 225 new names beyond the 431 already scanned and added 12 built connectors (`ARIES`, `PAYSERA`, `BINANCE_TH`, `OKX_TR`, `KUCOIN_TR`, `BYBIT_TR`, `COINCATCH`, `FMFW`, `YOBIT`, `EXTENDED`, `LIGHTER`, `NOVIG`); 40 near-misses, 171 fails and 2 dropped research passes (`COSMIC_TRADE`, `ASTER`) count as fail. Built connectors now: 162 (`DEMO` + 161 live read-only connectors); checked 656, pass 162, fail 494, queued 0.

Note on the day 11 row: 33 new names were checked (4 pass, 29 fail). Two day 7 fails were rechecked and moved to pass (`COINW`, `BINGX`), so the row shows 6 pass and 27 fail net. `TAPBIT` was rechecked and stays fail (already counted on day 9).

The tally adds up: 114 built + 0 queued = 114 pass; 114 pass + 165 fail = 279 checked. The country sweep count is tracked in `plans/country-broker-research.md` and is reported separately from the global candidate tally.

## Already built before day 1 (skip)

Used as the baseline. All pass the rule and stay registered: `alpaca`, `binance`, `clear`, `coinbase`, `etoro`, `interactive-brokers`, `kraken`, `moomoo`, `questrade`, `tradestation`, `tradier`, `trading212`, `upstox`, `webull`, `zerodha`, plus `demo` and `generic`.

## Batch 1 — Jay's chosen six (2026-12-21)

All six pass the rule: official docs, self-serve credentials or OAuth, read access to accounts, balances, positions and history.

| Broker | Id | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Tiger Brokers | `TIGER` | pass | Official OpenAPI REST reference; OAuth client credentials + `X-TIGR-UID`; accounts, assets, positions, order transactions | Yes (Tiger developer portal) | Yes | Yes | https://enterprise-docs.itigerup.com/reference/overview |
| OANDA | `OANDA` | pass | Official v20 REST API; personal access token; accounts, summary, open positions, transactions | Yes (account portal) | Yes | Yes | https://developer.oanda.com/rest-live-v20/introduction/ |
| IG | `IG` | pass | Official REST API; self-serve API key from My Account; login returns CST and X-SECURITY-TOKEN; accounts, positions, transactions | Yes | Yes | Yes | https://labs.ig.com/rest-trading-api-guide.html |
| Angel One | `ANGEL_ONE` | pass | Official SmartAPI; self-serve API key; client login with password + TOTP; RMS, holdings, positions, trade book | Yes | Yes | Yes | https://smartapi.angelone.in/docs |
| Kiwoom Securities | `KIWOOM` | pass | Official REST API; app key + secret OAuth token; account list, balance, transaction history | Yes (Kiwoom developer portal) | Yes | Yes | https://openapi.kiwoom.com/guide/apiguide?dummyVal=0 |
| PPI | `PPI` | pass | Official REST API v1; self-serve API credentials from PPI portal; accounts, balances and positions, movements | Yes (PPI portal) | Yes | Yes | https://itatppi.github.io/ppi-official-api-docs/api/documentacionRest/ |

PPI notes: the official production host used by the connector is `https://clientapi.portfoliopersonal.com` and the sandbox host is `https://clientapi_sandbox.portfoliopersonal.com` (the sandbox Swagger is linked from the official docs; confirm the live host in the PPI portal before live use).

## Batch 2 — Crypto exchanges (26 named in the brief)

Day 1 built 5 of these. Day 2 built the other 20. All 25 passing exchanges are now built.

| Exchange | Id | Result | Why | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| Bitstamp | `BITSTAMP` | pass | Official REST API v2, self-serve API key + secret, balance and user transactions | Yes | Yes | https://www.bitstamp.net/api/ |
| Bitfinex | `BITFINEX` | pass | Official v2 REST API, self-serve key + secret, wallets, positions and trade history | Yes | Yes | https://docs.bitfinex.com/docs |
| OKX | `OKX` | pass | Official v5 REST API, self-serve key + secret + passphrase, balances, positions, fills, bills | Yes | Yes | https://www.okx.com/docs-v5/en/ |
| Bybit | `BYBIT` | pass | Official v5 REST API, self-serve key + secret, wallet balance, positions, executions | Yes | Yes | https://bybit-exchange.github.io/docs/v5/intro |
| KuCoin | `KUCOIN` | pass | Official REST API, self-serve key + secret + passphrase, accounts, fills | Yes | Yes | https://www.kucoin.com/docs/beginners/introduction |
| Gate.io | `GATEIO` | pass | Official API v4, self-serve key + secret, spot accounts, spot trades | Yes | Yes | https://www.gate.io/docs/developers/apiv4/en/ |
| Gemini | `GEMINI` | pass | Official REST API, self-serve key + secret, balances, positions, transfers | Yes | Yes | https://docs.gemini.com/rest-api/ |
| Crypto.com Exchange | `CRYPTO_COM` | pass | Official Exchange API v2, self-serve key + secret, account, positions, trades | Yes | Yes | https://exchange-docs.crypto.com/exchange/v1/rest-ws/index.html |
| Bitget | `BITGET` | pass | Official v2 REST API, self-serve key + secret + passphrase, assets, positions, fills | Yes | Yes | https://www.bitget.com/api-doc/common/intro |
| MEXC | `MEXC` | pass | Official REST API v3, self-serve key + secret, account balance, my trades (symbol required) | Yes | Yes | https://www.mexc.com/api-docs/spot-v3/overview |
| HTX (Huobi) | `HTX` | pass | Official REST API, self-serve key + secret, accounts, balance, match results (symbol required) | Yes | Yes | https://www.htx.com/en-us/opend/newApiPages/ |
| Upbit | `UPBIT` | pass | Official REST API, self-serve key + secret, JWT HS256, accounts/balances, closed orders | Yes | Yes | https://docs.upbit.com/ |
| Bithumb | `BITHUMB` | pass | Official REST API v1, self-serve key + secret, JWT HS256, accounts and orders | Yes | Yes | https://apidocs.bithumb.com/ |
| Coinone | `COINONE` | pass | Official REST API v2.1, self-serve key + secret, balances and completed orders | Yes | Yes | https://docs.coinone.co.kr/ |
| Korbit | `KORBIT` | pass | Official REST API v2 (Digital X, Mirae Asset), self-serve key + secret, balances and my trades | Yes | Yes | https://docs.korbit.co.kr/ |
| Coincheck | `COINCHECK` | pass | Official REST API, self-serve key + secret, balance and transaction history | Yes | Yes | https://coincheck.com/documents/exchange/api |
| bitFlyer | `BITFLYER` | pass | Official REST API, self-serve key + secret, balance, positions, executions | Yes | Yes | https://lightning.bitflyer.com/docs |
| Backpack | `BACKPACK` | pass | Official exchange API, self-serve API key + Ed25519 secret, capital, positions, fills | Yes | Yes | https://docs.backpack.exchange/ |
| Deribit | `DERIBIT` | pass | Official JSON-RPC API, OAuth2 client credentials with read-only scopes, summaries, positions, transaction log | Yes | Yes | https://docs.deribit.com/ |
| BitMart | `BITMART` | pass | Official REST API, self-serve key + secret + memo, spot wallet and trades | Yes | Yes | https://developer-pro.bitmart.com/en/ |
| LBank | `LBANK` | pass | Official REST API v3, self-serve key + secret, wallet balance, positions, trade history | Yes | Yes | https://www.lbank.com/apidocs/guides/integration |
| XT | `XT` | pass | Official REST API v4, self-serve key + secret, balances and trade history | Yes | Yes | https://doc.xt.com/ |
| Phemex | `PHEMEX` | pass | Official REST API, self-serve key + secret, account positions and spot trades | Yes | Yes | https://phemex-docs.github.io/ |
| CoinJar | — | fail | No public documented self-serve retail API found (no open developer docs or self-serve key portal) | — | No | — |
| Independent Reserve | `INDEPENDENT_RESERVE` | pass | Official REST API, self-serve key + secret, accounts, balances and transactions | Yes | Yes | https://www.independentreserve.com/API |
| BTC Markets | `BTC_MARKETS` | pass | Official REST API v3, self-serve key + secret, balances and trades | Yes | Yes | https://docs.btcmarkets.net/ |

Crypto build status after day 2: all 25 passing exchanges are built. 1 failed (`COINJAR`). Notes from the day 2 doc check: Korbit docs now use the Digital X (Mirae Asset) host `https://api.digitalx.miraeasset.com`; MEXC, HTX, Korbit, Phemex and XT need an optional `symbol` credential for trade history; Coinone needs optional `quoteCurrency` and `targetCurrency`; Phemex defaults to the `USD` contract account unless `currency` is set.

## Day 3 — United States/Canada and United Kingdom/Europe (2026-12-21)

### Built in batch 3 (7)

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Public.com | `PUBLIC` | US | pass | Official API docs; personal secret token in Account Settings > Security > API, no approval required; accounts, portfolio v2 (balance, positions), history | Yes | Yes | Yes | https://public.com/api/docs |
| tastytrade | `TASTYTRADE` | US | pass | Official developer docs; personal OAuth application in account with `read` scope and refresh-token grant; accounts, balances, positions, transactions | Yes | Yes | Yes | https://developer.tastytrade.com/ |
| NDAX | `NDAX` | Canada | pass | Official v3 REST docs (public); API key created in the NDAX account with permissions; key + secret + passphrase HMAC signing; accounts, positions, account movements | Yes | Yes | Yes | https://docs.ndax.in/ |
| Capital.com | `CAPITAL_COM` | UK/Europe | pass | Official OpenAPI docs; API key in Settings > API integrations plus login; accounts, positions, transaction history | Yes | Yes | Yes | https://open-api.capital.com/ |
| Freedom24 | `FREEDOM` | UK/Europe | pass | Official Tradernet API docs; customer-generated public/private API key pair, HMAC-SHA256 signing; `getPositionJson` cash and positions | Yes | Yes | Yes | https://freedom24.com/tradernet-api |
| Fio banka | `FIO` | Czechia | pass | Official API PDF; token created by the customer in Internetbanking with account-monitoring (read) permission; account statement and movements | Yes | Yes (bank API) | Yes | https://www.fio.cz/bankovni-sluzby/api-bankovnictvi |
| Indexa Capital | `INDEXA` | Spain | pass | Official API REST docs; read-only personal token in User settings > Applications, GET only; accounts, portfolio overview and positions | Yes | Yes | Yes | https://indexacapital.com/en/api-rest-v1 |

Day 3 notes: `FREEDOM` and `INDEXA` return `[]` from `getTransactions` because their official docs publish no transaction-history endpoint or schema. `FIO` is a bank-account token API, so `getPositions` returns `[]`. `NDAX` uses the documented `X-NDAX-*` headers and HMAC-SHA256 over timestamp + method + route + body with the base64-decoded secret. `CAPITAL_COM` exchanges the API key and login for `CST` and `X-SECURITY-TOKEN` session headers.

### Pass but still queued to build (2)

| Broker | Id | Why queued |
| --- | --- | --- |
| Exness | `EXNESS` | Pass: official API docs, self-serve API key with a Trading Read-only scope, Ed25519 request signing and access-point discovery. The official snapshot endpoint docs are script-rendered and the `account_state` / position field names could not be read from public docs, so no field mapping was written yet. |
| comdirect | `COMDIRECT` | Pass: official REST API page says customers register in the personal area and download OAuth client credentials; Swagger documents balances, depot positions and transactions. The login needs a session-TAN second factor. A connector needs a design for the TAN step before build. |

### Blocked in batch 3 (15)

| Broker | Region | Reason |
| --- | --- | --- |
| Charles Schwab | US | Individual Developer role exists, but Trader API product access and app approval are reviewed by Schwab (about two business days); refresh token lasts 7 days. Not self-serve at the access step. |
| E*TRADE | US | Official docs require a key request/questionnaire and production key issuance; not instant self-serve. |
| Saxo Bank | Europe | OpenAPI live application needs an application request and may need evaluation and approval; simulation is open. |
| Dukascopy | Europe | JForex is a Java client SDK, not a documented self-serve REST API key. |
| Directa SIM | Italy | API needs a service agreement and is subject to provider control; no public self-serve key REST docs found. |
| TradeVille | Romania | API for personal use needs a signed contract addendum through the helpdesk. |
| Futu / moomoo group | Europe/Asia | Futu OpenAPI is a local OpenD gateway plus SDK with questionnaire and agreements; the newer REST OAuth client self-registration for retail users was not confirmed. |
| Kuzey Menkul | Turkey | API key issuance is not shown as self-serve and access has a monthly fee unless a commission threshold is met. |
| Banca Sella | Italy | PSD2/OpenAPI access is through Fabrick/third-party onboarding, not a retail self-serve key. |
| Komercni banka | Czechia | PSD2 AIS API needs a PSD2 licence and qualified certificate; business add-on is fee-based. |
| Air Bank | Czechia | Official AISP docs: access only for entities with a PSD2 licence. |
| MONETA Money Bank | Czechia | API token is for business accounts only, with service activation and contract. |
| CSOB | Czechia | Real-data API needs a Czech National Bank licence and certificate. |
| Ceska sporitelna | Czechia | Premium Accounts API v3 exists, but portal says production credentials are generated after approval and Premium APIs may need a bank contract; natural-person self-serve production access is not confirmed. |
| Banco Invest | Portugal | Portal registration and sandbox exist, but live PSD2 use needs an eIDAS certificate and TPP status. |

## Rest of the global candidate list (day 4+)

Source: the earlier 153-entry draft list in git history. These are **not checked yet**; they are queued for day 4 onward, region by region. No connector is built for them until the rule is confirmed.

### United States & Canada
All 5 names were checked on day 3 (3 built, 2 blocked). No names remain.

### United Kingdom & Europe
All 19 names were checked on day 3 (4 built, 2 pass queued, 13 blocked). No names remain.

### India
All 37 names were checked on day 4 (3 built, 8 pass queued, 26 blocked). No names remain.

### Asia-Pacific
All 40 names were checked on day 4 (2 built, 38 blocked). No names remain.

### Latin America
`IOL`

### Other crypto / digital asset candidates from the old draft
`BITPANDA`, `COINSPOT`, `LUNO`, `REVOLUTX`, `SHAKEPAY`, `VALR`, `ROBINHOOD_CRYPTO`, `BTCTURK`, `PARIBU`, `BITEXEN`, `BIT2C`, `BITLO`, `COINSQUARE`, `BITBUY`, `TRADEWISE`, `DARVAS`, `EFG_HERMES`, `EGXAPI`

## Day 4 — India and Asia-Pacific (2026-12-21)

### Built in batch 4 (5)

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Dhan | `DHAN` | India | pass | Official DhanHQ v2 docs: individual user generates an access token at web.dhan.co, trading APIs are free; `/profile`, `/holdings`, `/positions`, `/fundlimit`, `/ledger` | Yes | Yes | Yes | https://dhanhq.co/docs/v2/ |
| FYERS | `FYERS` | India | pass | Official API v3 docs: individual app created in the API dashboard, standard API access is free; `/profile`, `/funds`, `/holdings`, `/positions` | Yes | Yes | Yes | https://fyers.in/api-docs/v3/api/ |
| Tradejini | `TRADEJINI` | India | pass | Official developer docs: active retail account registers an Individual app, token exchange, static IP whitelist; `/api/oms/limits`, `/holdings`, `/positions`, `/trades` | Yes | Yes | Yes | https://developer.tradejini.com/docs |
| bitbank | `BITBANK` | Japan | pass | Official bitbank API docs: self-serve API key and secret, HMAC-SHA256 nonce signing; `/user/assets`, `/user/spot/trade_history` | Yes | Yes | Yes | https://github.com/bitbankinc/bitbank-api-docs/blob/master/rest-api.md |
| GMO Coin | `GMOCOIN` | Japan | pass | Official GMO Coin docs: account holder creates API keys in the member page with permissions, HMAC-SHA256 signing; `/v1/account/assets`, `/v1/latestExecutions` | Yes | Yes | Yes | https://api.coin.z.com/docs/en |

Day 4 notes: `DHAN` reads the ledger for transactions. `FYERS` returns `[]` from `getTransactions` because the public reference does not state the ledger request path or HTTP method. `TRADEJINI` returns `[]` from `getTransactions` because its trades rows carry a time of day without a date. `BITBANK` takes an optional `pair` credential for trade history. `GMOCOIN` uses the documented `API-KEY` / `API-TIMESTAMP` / `API-SIGN` headers.

### Pass but still queued to build (8 India names)

| Broker | Id | Why queued |
| --- | --- | --- |
| Alice Blue | `ALICEBLUE` | Pass: individual app key and secret are self-serve. The v2 API read endpoint paths and response fields were not verified in public docs in this pass. |
| Zebu | `ZEBU` | Pass: client id and secret key are generated in the MYNT app. OAuth code exchange and token refresh need a redirect-flow design. |
| Firstock | `FIRSTOCK` | Pass: self-serve API key, login with SHA-256 password and TOTP; limits and position book fields verified, holdings fields incomplete in docs. |
| Pocketful | `POCKETFUL` | Pass: app id and secret created in Pocketful Web, API described as free. Endpoint paths and fields not verified yet. |
| Definedge | `DEFINEDGE` | Pass: credentials from MyAccount > API Config. Holdings, positions and trades paths listed; login detail not fully verified. |
| Stoxkart | `STOXKART` | Pass: Superr API signup, API described as free. Login redirect and token exchange need a design pass. |
| SMC | `SMC` | Pass: ACE API signup, FAQ says free. Token exchange detail not verified yet. |
| TradeSmart | `TRADESMART` | Pass: v2 docs say personal apps work with no review and API access is free. Endpoint paths and fields not verified yet. |

### Blocked in batch 4 (64) and reason kind

**No official public retail API found (32):** `ESPRESSO`, `IIFL`, `INDMONEY`, `JMFINANCIAL`, `KOTAK`, `MOTILAL_OSWAL`, `MSTOCK`, `NUBRA`, `NUVAMA`, `PAYTM_MONEY`, `PLCAPITAL`, `RUPEEZY`, `SAHI`, `SAMCO`, `VENTURA`, `TRADEPLUS` (India); `GOTRADE`, `KABU`, `YUANTA_KR`, `TACHIBANA`, `SINOPAC`, `KGI`, `VALUABLE_CAPITAL`, `ARROW`, `CONCORD`, `HUANAN`, `FIRSTSEC`, `CREDITAS`, `FUTURA`, `NEWTON`, `HDFC_SECURITIES`, `RAKUTEN_WALLET` (Asia-Pacific).

**Approval, contract or partner access (18):** `FIVEPAISA` (Developer API tied to an all-in-one account, self-serve issuance not confirmed), `FLATTRADE` (API key creation follows an order-frequency procedure), `SHAREKHAN` (email and signed terms, manual activation), `NIRMAL_BANG` (App Key and Secret Key need admin approval), `ANAND_RATHI` (dashboard subscription and broker approval); `KIS` (terms describe use through an intermediary or partner), `POEMS` (API portal aimed at partner integrations), `SSI` (FastConnect for clients and partners), `TCBS` (retail self-serve not confirmed), `SETTRADE` (customer must request activation through the broker, market-data fees may apply), `LONGRIDGE` (developer verification and OpenAPI permission application), `YUANTA` (risk disclosure, API test and broker assistance), `ESUN` (API application and risk declaration), `TAISHIN` (online risk signing and API verification), `USMART` (application and API authorization agreement), `MEGA` (risk declaration, application and emailed approval), `MASTERLINK` (API permission application), `PRESIDENT` (application and approval after testing).

**Paid plan or fee (1):** `GROWW` (official docs require an active Trading API subscription that the user buys).

**Needs Jay's decision or verification (13):** `SHOONYA` (key from PRISM portal, but API subscription pricing and free status not confirmed), `BIGUL` (individual apps exist, IP whitelisting and API eligibility terms need confirmation), `ICICI_DIRECT` (Breeze API exists; retail self-serve key issuance and complete read schema not confirmed), `INDIRA` (REST docs exist; self-serve credential issuance not confirmed); `DB_SECURITIES` (online app with account-specific key, read-only scope not confirmed), `DNSE` (self-serve key, read-only-only scope not confirmed), `INNOVESTX` (self-serve key, brokerage data coverage not confirmed), `LS_SECURITIES` (needs XingAPI application), `NH_INVESTMENT` (account-holder API application, read-only scope not confirmed), `KB_SECURITIES` (personal-customer API beta with online application), `TOSS` (key issuance for account holders, read-only-only permission not confirmed), `FUBON` (certificate login, self-serve key issuance not confirmed), `MERITZ` (free app key for individuals, exact read fields not verified).

### EXNESS and COMDIRECT recheck

Both stay queued. `EXNESS`: the snapshot endpoint and top-level keys (`account_state`, `positions`, `orders`) are public, but the nested balance and position field lists are still not shown in public docs. `COMDIRECT`: the official guide confirms a TAN second factor is needed to set up the API session before any read call, so the connector needs a TAN design.

## Blocked / failed summary

- `COINJAR` — no public documented self-serve retail API found. Blocked; no stub built.
- Day 3 blocked (15): `SCHWAB`, `ETRADE`, `SAXO`, `DUKASCOPY`, `DIRECTA`, `TRADEVILLE`, `FUTU`, `KUZEY`, `SELLA`, `KOMERCNI`, `AIRBANK`, `MONETA`, `CSOB`, `CESKA`, `BANCO_INVEST`. Reasons in the day 3 table.
- Day 4 blocked (64): split above by reason kind (32 no public API, 18 approval or partner, 1 fee, 13 needs Jay's decision).

## Day 5 — queued names, old crypto draft and new global pool (2026-12-22)

### Built in batch 5 (8)

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Pocketful | `POCKETFUL` | India | pass | Official API docs: app id and secret created in Pocketful Web, API is free; funds, holdings, positions and trades paths and fields verified | Yes | Yes | Yes | https://api.pocketful.in/ |
| Luno | `LUNO` | South Africa / global | pass | Official API docs: API key and secret created in account settings, Basic auth; `/api/1/balance` and `/api/1/transactions` | Yes | Yes | Yes | https://www.luno.com/developers/api |
| Bitso | `BITSO` | Mexico / LatAm | pass | Official API docs: API key and secret created in account, HMAC-SHA256 signing; `/api/v3/balance/`, `/api/v3/user_trades/` | Yes | Yes | Yes | https://docs.bitso.com/bitso-api/docs/get-account-balance |
| Paribu | `PARIBU` | Turkey | pass | Official API docs: API key and secret created in account, HMAC-SHA256 signing; `/user/assets`, `/trades/history` | Yes | Yes | Yes | https://docs.paribu.com/api/getting-started/obtaining-api-keys |
| CoinDCX | `COINDCX` | India | pass | Official API docs: API key and secret created in account, HMAC-SHA256 over JSON body; `/exchange/v1/users/balances`, `/exchange/v1/orders/trade_history` | Yes | Yes | Yes | https://docs.coindcx.com/ |
| BtcTurk | `BTCTURK` | Turkey | pass | Official API docs: API key and base64 secret created in account, HMAC-SHA256 stamp signature; `/api/v1/users/balances`, `/api/v1/users/transactions/trade` | Yes | Yes | Yes | https://global.btcturk.com/apidoc/general-information |
| VALR | `VALR` | South Africa | pass | Official API docs: API key and secret with View permission, HMAC-SHA512 signing; `/v1/account/balances` | Yes | Yes | Yes | https://docs.valr.com/ |
| CoinSpot | `COINSPOT` | Australia | pass | Official API v2 docs: read-only API key and secret created in account settings, HMAC-SHA512 sign; `/api/v2/ro/my/balances`, `/api/v2/ro/my/transactions` | Yes | Yes | Yes | https://www.coinspot.com.au/v2/api |

Day 5 notes: `VALR` returns an empty transaction list because the public docs do not show the account trade-history response schema. `POCKETFUL` sends `x-authorization-token` and `x-device-type: WEB`. `BTCTURK` decodes the base64 secret before HMAC signing. `COINSPOT` uses read-only endpoints only.

### Queued names resolved

- `ALICEBLUE` — fail: API access needs an email request to Alice Blue support, so key issuance is not self-serve.
- `FIRSTOCK` — fail: Firstock public docs do not confirm self-serve key issuance for retail users; access goes through a vendor or API key issued on request.
- `IOL` — fail: API activation needs a request to IOL; access is not self-serve.
- `POCKETFUL` — pass, built (see above).
- `ZEBU`, `DEFINEDGE`, `STOXKART`, `SMC`, `TRADESMART`, `EXNESS`, `COMDIRECT` — stay pass and queued. Reasons are unchanged: `ZEBU` needs an OAuth redirect design; `DEFINEDGE` and `STOXKART` need the token exchange and field detail verified; `SMC` and `TRADESMART` need token exchange and endpoint field verification; `EXNESS` needs nested position and balance field names; `COMDIRECT` needs a TAN session design.

### Old crypto / digital asset candidates (18)

Pass and built (5): `COINSPOT`, `LUNO`, `VALR`, `BTCTURK`, `PARIBU`.

Pass but queued (3): `BITPANDA` (self-serve API key; portfolio and operations return asset UUIDs with no symbol lookup endpoint), `REVOLUTX` (retail API keys in app, Ed25519 signing; endpoint paths not fully verified), `ROBINHOOD_CRYPTO` (US only, API key plus signature; endpoint field schema not verified).

Fail (10):

| Name | Reason kind | Reason |
| --- | --- | --- |
| `SHAKEPAY` | No public API | No official public API docs found for retail accounts |
| `BITEXEN` | Unverified private schema | Private request signing string and history fields not verified in public docs |
| `BIT2C` | Unverified private schema | Private signing scheme and private trade history fields not verified |
| `BITLO` | Manual access | API key is issued by customer support on request |
| `COINSQUARE` | Approval | API access limited to approved or eligible clients |
| `BITBUY` | No public API | No official public API docs found |
| `TRADEWISE` | No public API | No unambiguous provider or public docs found |
| `DARVAS` | Partner contract | Broker integration contract with partner onboarding |
| `EFG_HERMES` | No public API | No public retail API docs found |
| `EGXAPI` | Not a broker API | Separate EGX data and trading service with its own keys, not a read-only broker account API |

### New global candidates (18)

Pass and built (2): `BITSO` (Mexico), `COINDCX` (India).

Pass but queued (3): `QUIDAX` (self-serve account developer keys with IP allowlist; base URL and auth schema not verified), `MERCADO_BITCOIN` (API key and OAuth2; balances documented, trade history schema not verified), `FOXBIT` (API key plus HMAC/Ed25519; accounts and trades paths exist, balances schema not verified).

Fail (13):

| Name | Region | Reason kind | Reason |
| --- | --- | --- | --- |
| `REVOLUT` (personal) | UK / Europe | No public API | Personal accounts publish no public API; Revolut X is queued as a separate product |
| `REVOLUT_BUSINESS` | UK / Europe | Paid plan | Business API needs a paid Grow or above plan |
| `SCALABLE_CAPITAL` | Germany | No public API | No official public API found |
| `TRADE_REPUBLIC` | Germany | No public API | No official public API found |
| `DEGIRO` | Netherlands | No public API | DEGIRO offers no API |
| `AVANZA` | Sweden | No public API | No official public API found |
| `NORDNET` | Nordics | Not onboarding | Nordnet is not onboarding new API customers |
| `BELO` | Argentina | Partner agreement | B2B agreement only |
| `BUSHA` | Nigeria | Business account | Business or verified merchant account required; retail self-serve not confirmed |
| `INDODAX` | Indonesia | No public API | No official public private-account API docs found |
| `PINTU` | Indonesia | No public API | No official public API docs found |
| `COINS_PH` | Philippines | Unverified self-serve | Private API details and self-serve key issuance not verified |
| `WAZIRX` | India | Unverified self-serve | Signed private endpoints exist, but retail self-serve key issuance not confirmed |

### Country sweep from British Indian Ocean Territory (35 countries)

The plan file `plans/country-broker-research.md` was not present in the repository, so it was created with a 35-row table starting at British Indian Ocean Territory and continuing in alphabetical order through Ethiopia (Brunei, Bulgaria, Burkina Faso, Burundi, Cambodia, Cameroon, Cape Verde, Cayman Islands, Central African Republic, Chad, Chile, China, Colombia, Comoros, Congo, Cook Islands, Costa Rica, Croatia, Cuba, Curacao, Cyprus, Czechia, Denmark, Djibouti, Dominica, Dominican Republic, Ecuador, Egypt, El Salvador, Equatorial Guinea, Eritrea, Estonia, Eswatini, Ethiopia). Every row was filled with candidates checked, pass/fail, connector built and reason on fail. All 35 rows failed this pass: no local retail broker or exchange with an official self-serve API was found beyond already-built global providers. Tally for the sweep: 0 pass, 35 fail, 0 built.

## Day 6 — queued resolution, country sweep and new global pool (2026-12-23)

### Queued names resolved (13)

Built (7):

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Stoxkart | `STOXKART` | India | pass | Official Superr docs: self-serve developer signup, free API; profile, funds, holdings, positions, order book and trade book paths and fields documented | Yes (Superr portal) | Yes | Yes | https://developers.stoxkart.com/api-documentation |
| SMC Global | `SMC` | India | pass | Official ACE docs: free API signup; profile, funds, holdings, positions, order book and trade book paths and fields documented | Yes (ACE portal) | Yes | Yes | https://smcaceapi.smctradeonline.com/api-documentation |
| TradeSmart | `TRADESMART` | India | pass | Official v2 docs: app key and secret created in the account; OAuth code exchange and POST read endpoints documented | Yes (account API menu) | Yes | Yes | https://apidocs.tradesmartonline.in/v2 |
| Bitpanda | `BITPANDA` | Austria / Europe | pass | Official Public API docs: self-serve key with `balance` and `transaction` scopes; `/v1/portfolio` and `/v1/operations` fields documented | Yes | Yes | Yes | https://docs.public.bitpanda.com/ |
| Revolut X | `REVOLUTX` | UK / Europe | pass | Official developer docs: API key created in the Revolut X web app plus Ed25519 key; balances, orders, trades and transactions paths and signing documented | Yes | Yes | Yes | https://developer.revolut.com/docs/guides/crypto-exchange/get-started/create-an-api-key |
| Robinhood Crypto | `ROBINHOOD_CRYPTO` | United States | pass | Official Crypto Trading API docs: credentials created in crypto account settings, Ed25519 signing, all read-only actions available on v2; accounts, holdings, orders | Yes (US only) | Yes | Yes | https://docs.robinhood.com/crypto/trading |
| Mercado Bitcoin | `MERCADO_BITCOIN` | Brazil / LatAm | pass | Official v4 docs: free API key id and secret self-created on the platform, OAuth2 client credentials; accounts and balances fields documented | Yes | Yes | Yes | https://api.mercadobitcoin.net/api/v4/docs |

Moved to fail (6):

| Broker | Id | Reason kind | Reason |
| --- | --- | --- | --- |
| Zebu | `ZEBU` | Unverified self-serve | Official OAuth and portfolio pages exist, but the token exchange path, free/self-serve access and complete read schemas are not published |
| Definedge | `DEFINEDGE` | Unverified schema | Official docs name the login flow, but the read endpoint paths and response fields are not published in the public docs |
| Exness | `EXNESS` | Unverified schema | Official docs confirm read-only key scope and Ed25519 signing, but the snapshot, position and order field schema is script-rendered and not published |
| comdirect | `COMDIRECT` | Not read-only | Official Swagger marks depot positions and order listing as `BROKERAGE_RW` (read and write), and the login needs a session-TAN second factor |
| Quidax | `QUIDAX` | Retail not confirmed | Official key-creation guide refers to a merchant account; retail self-serve read-only key access is not confirmed |
| Foxbit | `FOXBIT` | Unverified schema | Official docs confirm read permission, HMAC/Ed25519 signing and paths, but do not publish response schemas for accounts, trades or histories |

### New global candidates (30 checked)

Pass and built (5):

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Bitvavo | `BITVAVO` | Netherlands / Europe | pass | Official REST v2 docs: self-created API key with read permissions, HMAC-SHA256 signing; `/balance` and `/account/history` | Yes | Yes | Yes | https://docs.bitvavo.com/docs/rest-api/introduction |
| Futura Broker | `FUTURA` | Brazil / LatAm | pass | Official read-only API docs: self-serve token in Settings > Integrations, bearer auth; `/account/balance` and `/trades` fields documented; keys cannot trade or withdraw | Yes | No (API is read-only) | Yes | https://developers.futurabroker.com/en/docs/api |
| HitBTC | `HITBTC` | Global | pass | Official v3 docs: self-created key with separate read rights; Basic or HS256 auth; `/wallet/balance` and `/spot/history/trade` fields documented | Yes | Yes | Yes | https://api.hitbtc.com/ |
| Coinmate | `COINMATE` | Europe (Czechia) | pass | Official docs: API key pair generated in Account > API, HMAC-SHA256 signing; `/balances`, `/transactionHistory` | Yes | Yes | Yes | https://docs.coinmate.io/ |
| CoinEx | `COINEX` | Global | pass | Official API v2 docs: holder creates key in Developer Console, HMAC-SHA256 signing; spot balance, deposit and withdrawal history fields documented | Yes | Yes | Yes | https://docs.coinex.com/api/v2 |

Pass but still queued (14):

| Broker | Id | Region | Why queued |
| --- | --- | --- | --- |
| WhiteBIT | `WHITEBIT` | Europe / global | Pass: self-created key and HMAC-SHA512 signing documented. Exact balance and history response fields are not shown in public docs. |
| Bitkub | `BITKUB` | Thailand | Pass: account-settings key creation and HMAC-SHA256 signing documented, `/api/v4/wallet/balances` listed. Response fields not verified. |
| AltCoinTrader | `ALTCOINTRADER` | South Africa | Pass: account-created key with `read` permission and HMAC-SHA256 signing documented. Only `/balances` path verified; history paths not published. |
| Swyftx | `SWYFTX` | Australia | Pass: self-created API key and read scopes documented, balance and history paths listed. JWT refresh path and response fields not fully verified. |
| FiveWest | `FIVEWEST` | South Africa | Pass: API key and secret in profile API Management, bearer token; `/wallet/api/v1/balance` and trades fields documented. Trades host path needs confirmation. |
| Coinstash | `COINSTASH` | Australia | Pass: self-created bearer token with account reads on by default and trade/withdraw opt-in. GraphQL queries and fields documented; transaction search input needs detail. |
| Sahi | `SAHI` | India | Pass: self-serve key, selectable scopes, read scopes need no static IP; positions and holdings paths listed. Full response schema not verified. |
| KoinKoin | `KOINKOIN` | Nigeria / Ghana | Pass: Get API Key link and `X-API-Key`, private balance and history paths listed. Permission granularity and response fields not published. |
| CEX.IO | `CEXIO` | Global | Pass: Spot API key with Read permission, `get_my_transaction_history` documented. Balance path and full item fields not verified. |
| Pionex | `PIONEX` | Global | Pass: docs separate read permission, `/api/v1/account/balances` listed. Signing detail and response fields not yet verified. |
| BingX | `BINGX` | Global | Pass: new keys are read-only by default, HMAC signing and read endpoints documented. Full response fields not verified. |
| Poloniex | `POLONIEX` | Global | Pass: read permissions separate from write, `/accounts/balances` listed. Signing detail and response fields not yet verified. |
| Toobit | `TOOBIT` | Global | Pass: read-only keys need no KYC, account reads listed. Full endpoint paths and fields not yet verified. |
| CoinW | `COINW` | Global | Pass: new keys default to read-only, KYC C0 sufficient. Read endpoint paths and fields not yet verified. |

Fail (11):

| Name | Region | Reason kind | Reason |
| --- | --- | --- | --- |
| `LCX` | Liechtenstein | Unverified self-serve | Official docs describe key registration and `/api/balances`, but self-serve and read-only key access are not confirmed |
| `BITRUE` | Global | Unverified self-serve | Docs show `USER_DATA` endpoints but do not confirm self-serve retail key creation with read rights |
| `BIT2ME` | Spain | Sales contact | Official API description says to contact the sales team for API keys, so self-serve access is not established |
| `UPHOLD` | Global | Partner onboarding | Official API is enterprise OAuth with application onboarding, not confirmed self-serve for retail users |
| `WOO_X` | Global | Pre-generated key | Docs say the API key is pre-generated and must be requested from the provider |
| `EXMO` | Global | Unverified self-serve | Official reference does not verify self-serve read-only key creation or exact auth/schema |
| `PROBIT` | Global | Service status | Official site shows a service-termination notice and API access disabled; signing detail also unverified |
| `BITOASIS` | UAE / MENA | Unverified read-only | Token creation for Tier 1 accounts exists, but read-only permissions and balance read path are not verified |
| `LONG_BRIDGE` | Hong Kong / Singapore | Unverified self-serve | OpenAPI docs exist, but retail self-serve access and read paths were not confirmed |
| `COINHAKO` | Singapore | Contact required | Official docs require contacting a representative to arrange API access and register the key |
| `BITUNIX` | Global | Unverified self-serve | Docs require logging in to apply for an API key; self-serve without approval is not established |

### Country sweep day 6 (46 more countries)

The plan file `plans/country-broker-research.md` continued from the next country after Ethiopia and added 46 rows: Falkland Islands, Faroe Islands, Fiji, Finland, France, Gabon, Gambia, Georgia, Germany, Ghana, Greece, Greenland, Guatemala, Guinea, Guyana, Haiti, Honduras, Hong Kong, Hungary, Iceland, India, Indonesia, Iran, Iraq, Ireland, Israel, Italy, Ivory Coast, Jamaica, Japan, Jordan, Kazakhstan, Kenya, Kuwait, Kyrgyzstan, Laos, Latvia, Lebanon, Lesotho, Liberia, Libya, Liechtenstein, Lithuania, Luxembourg, Macau and Madagascar. Each row lists real local candidates checked for brokers, banks and crypto exchanges. No new connector came from the local sweep; global providers already built serve these markets. The one pass found in the sweep was KoinKoin in Ghana, which is recorded in the new global candidate list above. Sweep tally: 0 pass, 46 fail, 0 built.

## Day 7 — queued resolution, country sweep and new global pool (2026-12-24)

### Queued names resolved (14)

Built (8):

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| WhiteBIT | `WHITEBIT` | Europe / global | pass | Official v4 docs: self-created key with endpoint access restrictions; HMAC-SHA512 signing; `/api/v4/main-account/balance` fields and `/api/v4/main-account/history` fields documented | Yes | Yes | Yes | https://docs.whitebit.com/api-reference/authentication |
| Bitkub | `BITKUB` | Thailand | pass | Official v4 docs: key created in API Management (level-1 verified account), HMAC-SHA256 signing; `/api/v4/wallet/balances`, `/api/v4/crypto/deposits` and `/api/v4/crypto/withdraws` fields documented | Yes | Yes | Yes | https://github.com/bitkub/bitkub-official-api-docs/blob/master/rest-v4.md |
| AltCoinTrader | `ALTCOINTRADER` | South Africa | pass | Official OpenAPI: key with `read` permission, HMAC-SHA256 signing over timestamp, method, path and body; `/balances` and `/trades` fields documented | Yes | Yes | Yes | https://docs.altcointrader.co.za/ |
| Swyftx | `SWYFTX` | Australia | pass | Official docs: API key from Profile > API keys with read scopes, exchanged at `/auth/refresh/` for a JWT; `/user/balance/`, `/history/deposit/` and `/history/withdraw/` fields documented | Yes | Yes | Yes | https://docs.swyftx.com.au/ |
| FiveWest | `FIVEWEST` | South Africa | pass | Official docs: key and secret from the dashboard API tab (level-1 verification), bearer token from `/profile/api/v1/auth/token`; balance, deposit and withdrawal request fields documented | Yes | Yes | Yes | https://docs.fivewest.co.za/api-authentication/authentication |
| CEX.IO | `CEXIO` | Global | pass | Official legacy REST docs and support key guide: self-created key with the Read permission; HMAC-SHA256 signing; `/balance/` fields documented and `get_my_transaction_history` path documented | Yes | Yes | Yes | https://cex.io/rest-api |
| Pionex | `PIONEX` | Global | pass | Official Trade API docs: key with "Enable reading" permission; HMAC-SHA256 signing; `/api/v1/account/balances` and `/api/v1/trade/fills` fields documented | Yes | Yes | Yes | https://www.pionex.com/docs/api-docs/trade-api/general-info/authentication |
| Toobit | `TOOBIT` | Global | pass | Official docs: self-created read-only key (no KYC), `X-BB-APIKEY` and HMAC-SHA256 signing; `/api/v1/futures/balance`, `/api/v1/futures/positions` and `/api/v2/account/balance-flow` fields documented | Yes | Yes | Yes | https://api-docs.toobit.com/api/basic-information.html |

Moved to fail (6):

| Broker | Id | Reason kind | Reason |
| --- | --- | --- | --- |
| Coinstash | `COINSTASH` | Unverified read-only | Official GraphQL docs show a self-created bearer token, but do not confirm that a token can be limited to read-only scopes; full response fields are not published |
| Sahi | `SAHI` | Unverified schema | Official docs list read scopes, but key creation needs 2FA plus daily approval and the balance/history endpoint paths and full response schema are not published |
| KoinKoin | `KOINKOIN` | Unverified read-only | Official developer page shows `X-API-Key` endpoints, but does not confirm selectable read-only permissions or publish response schemas |
| BingX | `BINGX` | Unverified read-only | Official docs describe key creation and signing, but read-only permission settings and balance/history response fields are not confirmed in the public docs |
| Poloniex | `POLONIEX` | Unverified schema | Official API docs list `/accounts/balances`, but self-serve key permissions and the canonical signing string are not published in the reviewed docs |
| CoinW | `COINW` | Unverified schema | Key creation defaults to read-only, but the private request signing algorithm and deposit/withdrawal response fields are not published in the reviewed docs |

### New global candidates (6 checked)

Pass and built (1):

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HashKey Exchange | `HASHKEY` | Hong Kong | pass | Official REST API docs: user-created API key with READ-ONLY permission or READ/WRITE; HMAC-SHA256 signing; `/api/v1/account` balances and `/api/v1/account/trades` fields documented | Yes | Yes | Yes | https://docs.hashkey.com/glb/en/restapi/get-started |

Fail (5):

| Name | Region | Reason kind | Reason |
| --- | --- | --- | --- |
| `RAIN` | MENA | No production account API | Public docs found cover development and staging environments for a different Rain product; no production self-serve account API verified |
| `COINMENA` | MENA | No public API | No official primary docs found for user-created read-only account credentials or OAuth |
| `TOKOCRYPTO` | Indonesia | Unverified read-only | Official docs show signed account endpoints, but do not confirm a separate read-only key permission or publish balance/history response fields |
| `WALLBIT` | LatAm / global | Unverified schema | Developer docs list API keys with `read` permission and a balance endpoint, but the transaction endpoint path and response fields are not published |
| `LMAX` | Global | Partner access | Account API docs exist with API-key management, but retail self-serve access without approval or a partner relationship is not established |

### Country sweep day 7 (46 more countries)

The plan file `plans/country-broker-research.md` continued from the next country after Madagascar and added 46 rows: Malawi, Malaysia, Maldives, Mali, Malta, Marshall Islands, Mauritania, Mauritius, Mexico, Micronesia, Moldova, Monaco, Mongolia, Montenegro, Morocco, Mozambique, Myanmar, Namibia, Nauru, Nepal, Netherlands, New Zealand, Nicaragua, Niger, Nigeria, North Korea, North Macedonia, Norway, Oman, Pakistan, Palau, Palestine, Panama, Papua New Guinea, Paraguay, Peru, Philippines, Poland, Portugal, Puerto Rico, Qatar, Romania, Russia, Rwanda, Saint Kitts and Nevis and Saint Lucia. Each row lists real local candidates checked for brokers, banks and crypto exchanges. No new connector came from the local sweep; global providers already built serve these markets. Sweep tally: 0 pass, 46 fail, 0 built.

## Remaining worldwide list (day 8+)

- Queued passes to build: none. All pass names checked so far are built.
- Country table: continue from the next country after Saint Lucia in `plans/country-broker-research.md`.
- More crypto exchanges to check next: BitMEX, GOPAX, Zaif, Bitcoin.com Exchange, Bit2Me (sales contact), BitOasis and other exchanges with published read-only key permissions and public response schemas.
- Banks and neobrokers: Monzo, bunq and other bank APIs did not have a verified self-serve retail read-only path yet. Wallbit needs the transaction path and response fields published.
- Jay's target is over 150 working connectors. The checked pool is now exhausted except for new names, so day 8 needs more new exchanges and brokers with public read-only API docs.

## Day 8 — country sweep and new global pool (2026-12-24)

Country sweep continued from Saint Vincent and the Grenadines onward in `plans/country-broker-research.md`: 43 countries were added, each with candidates checked and a pass/fail result. All 43 failed: no local retail broker, bank or crypto exchange with an official, documented, self-serve read-only API was found beyond already-built global providers. Sweep tally for day 8: 0 pass, 43 fail, 0 built.

Blocked today and why:

| Broker | Id | Reason kind | Reason |
| --- | --- | --- | --- |
| AscendEX | `ASCENDEX` | Service closed | Exchange shut down in July 2026 and the API is closed |
| Wise | `WISE` | Not self-serve read-only | Personal API tokens are limited to business accounts and specific endpoints; balance statements are only for US/CA/AU/NZ/SG/MY business accounts |
| FXCM | `FXCM` | Unverified self-serve path | Public REST docs cover the legacy socket.io API; the FCLite key/OAuth path is not confirmed as self-serve read-only |
| Bitcoin.de | `BITCOIN_DE` | Not built / unverified | Official read-only key docs were not confirmed this run, so no connector was built; recorded as fail until verified |

### New global candidates (10 checked)

Pass and built (6):

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BitMEX | `BITMEX` | Global (Seychelles) | pass | Official REST API docs: user-created API keys, HMAC-SHA256 signing; `/user/margin`, `/position` and `/user/walletHistory` fields documented | Yes | Yes | Yes | https://docs.bitmex.com/api-explorer/bitmex-api |
| Delta Exchange | `DELTA` | India / global | pass | Official REST API v2 docs: self-serve API key with Read Data permission, HMAC-SHA256 signing; `/v2/wallet/balances`, `/v2/positions/margined` and `/v2/wallet/transactions` documented | Yes | Yes | Yes | https://docs.delta.exchange/ |
| NovaDAX | `NOVADAX` | Brazil | pass | Official API docs: self-serve key with Leitura e Consulta (read) permission, HMAC-SHA256 signing; `/v1/account/getBalance` and `/v1/orders/fills` documented | Yes | Yes | Yes | https://doc.novadax.com/en-US |
| MAX Exchange | `MAX` | Taiwan | pass | Official API v3 docs: self-serve API token after KYC, HMAC-SHA256 payload signing; `/api/v3/wallet/spot/accounts`, `/trades`, `/deposits` and `/withdrawals` documented | Yes | Yes | Yes | https://max.maicoin.com/documents/api |
| ICRYPEX | `ICRYPEX` | Turkey | pass | Official API docs: self-serve key at account API management, HMAC-SHA256 base64 signature; `/sapi/v1/wallet` and `/sapi/v1/trades` documented | Yes | Yes | Yes | https://github.com/icrypex-com/apidoc |
| Zaif | `ZAIF` | Japan | pass | Official Trading API docs: self-serve API key, HMAC-SHA512 signing; `get_info` and `trade_history` documented | Yes | Yes | Yes | https://zaif-api-document.readthedocs.io/ja/latest/TradingAPI.html |

Fail (4): see the blocked table above (`ASCENDEX`, `WISE`, `FXCM`, `BITCOIN_DE`).

## Day 9 — country sweep and new global pool (2026-12-26)

Queued passes to build: none. The four names blocked on day 8 were re-checked (`ASCENDEX`, `WISE`, `FXCM`, `BITCOIN_DE`) and stay blocked for the same reasons: AscendEX is closed, Wise personal tokens are business-only or limited to specific endpoints, FXCM publishes no confirmed self-serve read-only key or OAuth path, and Bitcoin.de read-only key docs are still not confirmed.

Blocked today and why:

| Broker | Id | Reason kind | Reason |
| --- | --- | --- | --- |
| AscendEX | `ASCENDEX` | Service closed | Exchange shut down in July 2026 and the API is closed |
| Wise | `WISE` | Not self-serve read-only | Personal API tokens are limited to business accounts and specific endpoints; balance statements are only for US/CA/AU/NZ/SG/MY business accounts |
| FXCM | `FXCM` | Unverified self-serve path | Public REST docs cover the legacy socket.io API; the FCLite key/OAuth path is not confirmed as self-serve read-only |
| Bitcoin.de | `BITCOIN_DE` | Unverified | Official read-only key docs could not be confirmed this run; recorded as fail until verified |

Country sweep continued with the unswept A–B block before British Indian Ocean Territory in `plans/country-broker-research.md`: 28 countries were added (Afghanistan through British Virgin Islands, skipping Australia, Austria, Belgium and Brazil already covered on earlier days). Argentina passed through Ripio, which is counted in the day 9 global list below; the other 27 failed because no local retail broker, bank or crypto exchange with an official self-serve read-only API was found. Sweep tally for day 9: 1 pass (already counted), 27 fail, 1 built.

### New global candidates (8 checked)

Pass and built (8):

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BitoPro | `BITOPRO` | Taiwan | pass | Official API v3 docs: self-serve key created in API Management with selectable read permission, HMAC-SHA384 payload signature; `/accounts/balance` and `/orders/trades/{pair}` fields documented | Yes | Yes | Yes | https://github.com/bitoex/bitopro-official-api-docs |
| BTSE | `BTSE` | Global | pass | Official REST and OpenAPI docs: self-created API key with a separate Read permission, HMAC-SHA384 signing; `/public-api/wallet/v1/user/assets`, `/user/walletHistory` and `/futures/api/v3/trade/positions` fields documented | Yes | Yes | Yes | https://docs.btse.com/authentication |
| BloFin | `BLOFIN` | Global | pass | Official API docs: self-created key with a separate READ permission, HMAC-SHA256 signing; `/api/v1/asset/balances`, `/api/v1/account/balance`, `/api/v1/account/positions` and `/api/v1/asset/bills` fields documented | Yes | Yes | Yes | https://docs.blofin.com/ |
| ZebPay | `ZEBPAY` | India | pass | Official API docs and client: API key created in API Trading with Read permission, HMAC-SHA256 query signing; `/api/v2/account/balance` and `/api/v2/ex/orders` fields documented | Yes | Yes | Yes | https://github.com/zebpay/zebpay-api-references |
| Ripio | `RIPIO` | Argentina / LatAm | pass | Official Retail API docs: self-created API credentials in the profile API tab with read scopes (`balance_read`, `general_data_read`, `trading_read`), HMAC-SHA256 signing; `/wallet/balance/` and `/wallet/transactions/` fields documented | Yes | Yes | Yes | https://apidocs.ripio.com/static/api/overview |
| Buda | `BUDA` | Chile / Colombia / Peru | pass | Official REST API v2 docs: self-created API key in account settings with selectable permission levels, HMAC-SHA384 signing; `/api/v2/balances` and `/api/v2/markets/<market>/orders` fields documented | Yes | Yes | Yes | http://api.buda.com/en |
| DeepCoin | `DEEPCOIN` | Global | pass | Official API docs: self-created API key with a Read Only permission, HMAC-SHA256 signing; `/deepcoin/account/balances`, `/deepcoin/account/positions` and `/deepcoin/trade/orders-history` fields documented | Yes | Yes | Yes | https://www.deepcoin.com/docs/authentication |
| OKJ | `OKJ` | Japan | pass | Official v5 API docs: self-created key in My API with a Read permission, HMAC-SHA256 signing; `/api/v5/account/balance`, `/api/v5/account/positions` and `/api/v5/account/bills-archive` fields documented | Yes | Yes | Yes | https://dev.okj.com/apidoc/v5 |

Fail (0) on the global list. Other names checked and not built: Tapbit (`TAPBIT`, API key requested by email to api@tapbit.com, not self-serve).

## Day 10 — blocked recheck, country sweep and new global pool (2026-12-27)

### Day 8 blocked names rechecked

| Name | Status | Reason |
| --- | --- | --- |
| `ASCENDEX` | fail | AscendEX ceased operations on 1 July 2026 and the API service is closed; no new keys can be created. |
| `WISE` | fail | Official docs limit personal API tokens to business accounts and payouts endpoints; personal balance statements are blocked by PSD2 for EU/UK users. Not a self-serve read-only portfolio API. |
| `FXCM` | fail | Official API page still lists FIX, Java and ForexConnect only; no self-serve REST read-only key path. |
| `BITCOIN_DE` | fail | Official docs still do not confirm a self-serve read-only account API key with published read endpoints. |

### Country sweep day 10 (30 territories and special regions)

`plans/country-broker-research.md` now includes the last unswept block: 30 remaining territories and special regions (Kosovo, Aland Islands, Ashmore and Cartier Islands, Baker Island, Christmas Island, Clipperton Island, Cocos (Keeling) Islands, Coral Sea Islands, French Guiana, French Polynesia, Gibraltar, Guadeloupe, Guernsey, Heard Island and McDonald Islands, Howland Island, Isle of Man, Jarvis Island, Jersey, Johnston Atoll, Kingman Reef, Martinique, Mayotte, Midway Islands, New Caledonia, Niue, Norfolk Island, Northern Mariana Islands, Palmyra Atoll, Pitcairn Islands and Reunion). Each row lists candidates checked for brokers, banks and crypto exchanges. All 30 failed: no local retail broker, bank or crypto exchange with an official, documented, self-serve read-only API was found. Sweep tally for day 10: 0 pass, 30 fail, 0 built.

### New global candidates (6 checked)

Pass and built (6):

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Bitrue | `BITRUE` | Global | pass | Official Spot API docs and key guide: user-created API key with read-only option, `X-MBX-APIKEY` and HMAC-SHA256 query signing; `/api/v1/account` and `/api/v2/myTrades` fields documented | Yes | Yes | Yes | https://github.com/Bitrue-exchange/Spot-official-api-docs |
| CryptoMarket (Notbank) | `CRYPTOMKT` | Chile / LatAm | pass | Official API v3 docs: API keys created in API Settings with read scopes, `HS256` HMAC-SHA256 authorization; `/wallet/balance`, `/spot/balance`, `/spot/history/trade` and `/wallet/transactions` fields documented | Yes | Yes | Yes | https://api.exchange.cryptomkt.com/ |
| Gopax | `GOPAX` | South Korea | pass | Official REST API docs: API key issued in the Gopax account, base64 HMAC-SHA512 signing; `/balances`, `/trades` and `/deposit-withdrawal-status` fields documented | Yes | Yes | Yes | https://gopax.github.io/API/index.en.html |
| WOO X | `WOOX` | Global | pass | Official v3 API docs: API key created in the WOO X console with READ permission, HMAC-SHA256 signing; `/v3/asset/balances`, `/v3/positions` and `/v3/trade/transactionHistory` fields documented | Yes | Yes | Yes | https://developer.woox.io/api-reference/guide |
| Bitunix | `BITUNIX` | Global | pass | Official OpenAPI docs: API key created in API management, double SHA-256 signing with nonce and timestamp; `/api/v1/futures/account`, pending positions and history trades fields documented | Yes | Yes | Yes | https://www.bitunix.com/api-docs |
| CoinTR | `COINTR` | Turkey | pass | Official Spot API v2 docs: API key with Read-Only permission created in API Key Management, base64 HMAC-SHA256 signing; `/api/v2/spot/account/info`, `/api/v2/spot/account/assets` and `/api/v2/spot/trade/fills` fields documented | Yes | Yes | Yes | https://www.cointr.com/api-doc/common/quick-start |

Fail (0) on the global list.

## Day 11 — wider global candidate pool (2026-12-28)

Queued passes to build: none. The country sweep is complete, so day 11 checked a wider global pool of brokers and exchanges in Asia, LatAm, the Gulf, Africa, Europe and Oceania. All six passing names were built. Two names that failed on day 7 (`COINW`, `BINGX`) were rechecked and now pass because the official docs now confirm read-only default keys plus the read endpoints and response fields. `TAPBIT` was rechecked and stays fail. `COINEX` was also rechecked and stays pass (already built).

### New global candidates (33 checked, plus 3 rechecks)

Pass and built (6):

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BitTrade | `BITTRADE` | Japan | pass | Official API reference: API key created in My Page > API > Create API Key with Read permission as the default; HMAC-SHA256 signing; `/v1/account/accounts`, `/v1/account/accounts/{account-id}/balance` and `/v1/order/matchresults` fields documented | Yes | Yes | Yes | https://api-doc.bittrade.co.jp/ |
| Coins.ph | `COINSPH` | Philippines | pass | Official REST API docs: API key created in Settings > General > API Management with Read only option, `X-COINS-APIKEY` and HMAC-SHA256 query signing; `/openapi/v1/account` and `/openapi/v1/asset/transaction/history` fields documented | Yes | Yes | Yes | https://docs.coins.ph/rest-api/ |
| BitOasis | `BITOASIS` | UAE / Middle East | pass | Official Public API 1.0 docs: verified user creates a token in Settings > API Token Management with selectable permissions and OTP; `Authorization: Bearer`; `/exchange/balances`, `/exchange/fiat-deposits`, `/exchange/fiat-withdrawals`, `/exchange/coin-deposits/{currency}` and `/exchange/coin-withdrawals/{currency}` fields documented | Yes | Yes | Yes | https://api.bitoasis.net/doc |
| Hotcoin | `HOTCOIN` | Global crypto exchanges | pass | Official API docs: API key created in API Management with Read permission; Huobi-style HMAC-SHA256 signing; `/v1/balance` and `/v1/order/matchresults` fields documented | Yes | Yes | Yes | https://www.hotcoin.com/en_US/docs |
| CoinW | `COINW` | Global crypto exchanges | pass (recheck, was fail on day 7) | Official docs: key created in API Management; new keys are read-only by default and read-only creation needs no 2FA; HMAC-SHA256 signature with `api_key`, `timestamp`, `nonce` and `command`; `POST /api/v1/private?command=returnBalances` and `command=returnUTradeHistory` fields documented | Yes | Yes | Yes | https://www.coinw.com/api-doc/en/spot-trading/account/get-spot-account-balance |
| BingX | `BINGX` | Global crypto exchanges | pass (recheck, was fail on day 7) | Official developer docs: key created in User Center > API Management; new keys are read-only by default; `X-BX-APIKEY` and HMAC-SHA256 over ASCII-sorted params; `/openApi/spot/v1/account/balance` and `/openApi/spot/v1/trade/myTrades` fields documented | Yes | Yes | Yes | https://developers.bingx.com/api-docs?id=apikey-create&view=docs |

Fail / blocked (30 checked):

| Name | Region | Reason kind | Reason |
| --- | --- | --- | --- |
| Bitazza | Thailand | Unverified self-serve | Official API docs describe account positions and key/signature auth, but the key is described as Bitazza-generated and a retail self-serve key flow was not verified |
| XREX | Taiwan | No public API verified | No official public developer API with a retail self-serve account-read key and documented read endpoint found |
| GDAC | South Korea | No public API verified | No official public developer API meeting the self-serve key and account-read rule found |
| Bitpoint | Japan | Restricted integration | Official API key page says the API is available only for Money Forward ME, not as a general public developer API |
| SBI VC Trade | Japan | No public API verified | No official public API that retail users can self-serve enable for account reads verified |
| Reku | Indonesia | Public data only | Official API docs cover public market data; a self-serve retail key and private balance endpoint were not verified |
| Coinhako | Singapore | Contact required | Official auth docs say to contact a Coinhako representative or email to arrange API access and register the public key |
| Longbridge OpenAPI | Hong Kong | Approval required | Official overview says users must complete developer verification and apply for OpenAPI permission |
| BitPreco | Brazil | Request by email | Official docs say API credentials are requested through the platform and sent by email; not confirmed as self-serve read-only |
| BitcoinTrade | Brazil | Unverified self-serve | Balance endpoint and `balance_read` permission documented, but self-serve key creation without approval was not verified |
| Brasil Bitcoin | Brazil | Unverified self-serve | Private balance and deposit endpoints documented, but self-serve key creation without approval was not verified |
| Buenbit | Argentina | No public API | No qualifying official public developer API or self-serve key flow verified |
| Lemon Cash | Argentina | No public API | No qualifying official public developer API or self-serve key flow verified |
| Xapo Bank | Global / LatAm | No public API | No qualifying official public developer API or self-serve key flow verified |
| Belo | Argentina | Business API only | Official APIs are for business treasury and end-user accounts; a retail self-serve key flow was not verified |
| Kanga Exchange | Poland | Unverified self-serve | Wallet list endpoint and HMAC-SHA512 signing documented, but self-serve key creation was not verified |
| Zonda | Poland | Merchant keys only | Official key instructions cover merchant Crypto Pay integrations; no retail exchange account read-only key verified |
| Coinmetro | Europe / global | Unverified self-serve | Official REST collection shows JWT bearer reads, but a retail self-service read-only key flow was not verified |
| Yellow Card | Africa | Payments API only | Documented keys are for the Payments API, not a retail exchange account read API |
| Bitnob | Africa | Business API only | HMAC-authenticated API exists, but retail self-serve read-only exchange-account access was not established |
| Rain | MENA / Gulf | Public data only | Official developer result is unauthenticated public market data, not a private account API |
| Roqqu | Nigeria | Unverified read-only | Official docs show account credentials and address endpoints, but a retail self-serve read-only key for balances and history was not established |
| Tapbit | Global | Contact required (recheck) | Official API page still asks users to email API support to use the API; stays fail |
| CoinMENA | MENA / Gulf | No public API verified | No official primary docs for a self-serve retail read-only account API found |
| BitVenus | Global | No public API verified | No qualifying self-serve retail read-only account API verified |
| Emirex | Global | No public API verified | No qualifying self-serve retail read-only account API verified |
| Coinsbit | Global | No public API verified | No qualifying self-serve retail read-only account API verified |
| P2B | Global | No public API verified | No qualifying self-serve retail read-only account API verified |
| LCX | Liechtenstein | Unverified self-serve | Key creation exists, but self-serve and read-only key access were not confirmed |
| OSL | Hong Kong | Premium / institutional | Official API introduction says REST access is a premium feature for corporate, institutional, professional investor and omnibus clients; retail users are not eligible |

No queued passes remain. No new country rows were added to `plans/country-broker-research.md` on day 11 because the country sweep is complete.

## Day 12 — wider global candidate pool (2026-12-28, early run)

Queued passes to build: none. The country sweep is complete, so day 12 checked a wider global pool of 48 brokers, banks and exchanges across Asia, Europe, the Americas, the Middle East and Africa. All eight passing names were built. `UPBIT_SG`, `UPBIT_ID` and `UPBIT_TH` are the separately documented Upbit Global deployments for Singapore, Indonesia and Thailand, with their own regional hosts and API keys. `STARLING` passed an early check and was built in the same run.

### New global candidates (48 checked)

Pass and built (8):

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LATOKEN | `LATOKEN` | Global crypto exchanges | pass | Official API v2 docs and key guide: a key created in Profile > API Keys can use the Read Only permission set; `X-LA-APIKEY` and `X-LA-SIGNATURE` with HMAC-SHA256 over `GET` + path + query string; `/v2/auth/account` (balances) and `/v2/auth/trade` fields documented | Yes | Yes | Yes | https://api.latoken.com/doc/v2 |
| Biconomy | `BICONOMY` | Global crypto exchanges | pass | Official V3 API docs: a signed-up user creates a key in API Management with fine-grained scopes `asset.read` and `spot.read`; `X-API-KEY`, `X-API-SIGN` (HMAC-SHA256 over sorted query plus timestamp) and `X-API-TIMESTAMP`; `/api/v3/account/assets` and `/api/v3/trade/myTrades` fields documented | Yes | Yes | Yes | https://github.com/BiconomyOfficial/APIDocs |
| BigONE | `BIGONE` | Global crypto exchanges | pass | Official API docs and API key setup: a user creates a key in API Settings with selectable read scopes (view account balance, view trade information, view deposit and withdrawal history); per-request HS256 JWT (`OpenAPIV2`, API key, nanosecond nonce); `/viewer/accounts`, `/viewer/trades`, `/viewer/deposits` and `/viewer/withdrawals` fields documented | Yes | Yes | Yes | https://open.big.one/docs |
| WEEX | `WEEX` | Global crypto exchanges | pass | Official API docs and help guide: a key created in Account > API Management defaults to Read Only; `ACCESS-KEY`, `ACCESS-SIGN` (base64 HMAC-SHA256 over timestamp + method + path + query), `ACCESS-PASSPHRASE` and `ACCESS-TIMESTAMP`; spot `/api/v3/account` and `/api/v3/myTrades` fields documented | Yes | Yes | Yes | https://www.weex.com/api-doc/products/spot/QuickStart/GeneralInformation |
| Upbit Singapore | `UPBIT_SG` | Asia-Pacific | pass | Official Upbit Global docs: API key issued in My Profile > Open API with View Account permission; JWT HS256 bearer token; `GET /v1/accounts` and `GET /v1/orders`; Singapore host `https://sg-api.upbit.com` | Yes | Yes | Yes | https://global-docs.upbit.com/ |
| Upbit Indonesia | `UPBIT_ID` | Asia-Pacific | pass | Official Upbit Global docs: API key issued in My Profile > Open API with View Account permission; JWT HS256 bearer token; `GET /v1/accounts` and `GET /v1/orders`; Indonesia host `https://api.upbit.co.id` | Yes | Yes | Yes | https://global-docs.upbit.com/ |
| Upbit Thailand | `UPBIT_TH` | Asia-Pacific | pass | Official Upbit Global docs: API key issued in My Profile > Open API with View Account permission; JWT HS256 bearer token; `GET /v1/accounts` and `GET /v1/orders`; Thailand host `https://th-api.upbit.com` | Yes | Yes | Yes | https://global-docs.upbit.com/ |
| Starling Bank | `STARLING` | United Kingdom & Europe | pass | Official developer docs and permissions page: customer creates a personal access token in the Developer Portal and selects read scopes (`balance:read`, `transaction:read`); Bearer token; `GET /api/v2/accounts`, `/api/v2/accounts/{accountUid}/balance` and `/api/v2/feed/account/{accountUid}/category/{categoryUid}/paginated-transactions` fields documented | Yes | Yes (bank API) | Yes | https://developer.starlingbank.com/docs |

Fail / blocked (40 checked):

| Name | Region | Reason kind | Reason |
| --- | --- | --- | --- |
| OrangeX | Global | Unverified key flow | OAuth/private methods are documented, but a user-facing self-serve grant flow and an exact private read endpoint schema were not verified |
| Ourbit | Global | Unverified self-serve | Key creation and read-only permission are documented, but the balance read applies to master-created subaccount keys; an own-account read-only key with balance endpoint was not confirmed |
| XeggeX | Global | Unverified read-only | Auth and endpoints are documented, but self-serve key creation, a read-only permission and the private account schema were not verified |
| CoinTiger | Global | Unverified read-only | Keys are created in account settings and private balance/history functions exist, but a read-only-only key permission was not confirmed |
| GRVT | Global | Unverified read-only | Docs say API keys are provisioned in the UI, but read-only permission and private read endpoint fields were not verified |
| TradeOgre | Global | No public docs | No official docs confirming self-serve read-only key creation and private read endpoint schemas were found |
| Bitforex | Global | No public docs | No current official docs confirming self-serve read-only account access were found |
| Bitci | Turkey | No public docs | No official self-serve read-only key and private read schema were found |
| Nexo | Global | No public docs | No official self-serve read-only account API docs were found |
| Wirex | Global | No public docs | No official self-serve read-only account API docs were found |
| Blockchain.com Exchange | Global | Unverified read-only | The `/accounts` endpoint and key creation are documented, but a read-only-only key scope was not confirmed |
| Kuna | Ukraine / global | Unverified read-only | Private balance is documented, but a selectable read-only key permission was not confirmed |
| CoinList Pro | United States / global | Unverified self-serve | Docs show `POST /keys` with a `read` option and `GET /balances`, but retail self-serve key creation in the current UI was not confirmed |
| Tradovate | United States | Paid add-on | Official API access page says API access needs a paid add-on and a minimum account balance |
| Binance.US | United States | Unverified read-only | Key creation and `/api/v3/account` are documented, but a read-only permission selection was not confirmed in the docs |
| Webull Australia and Japan | Australia / Japan | Approval required | Individual API applications are reviewed and approval is expected to take 1-2 business days |
| uSMART | Singapore | Eligibility limited | Open API is limited to customers with assets and requires an application; self-serve read-only access was not established |
| OSL Indonesia | Indonesia | Unverified read-only | Read-only permission is described as covering market data, and an account-read endpoint under read-only alone was not verified |
| Groww | India | Unverified self-serve | Holdings and positions endpoints exist, but free self-serve read-only credentials were not established |
| Shoonya | India | Unverified read-only | Account-read endpoints are documented, but a distinct read-only credential permission was not established |
| Fugle | Taiwan | Approval required | Trading API requires a service application, agreement, testing and review |
| Swissquote | Switzerland | Institutional only | Public documentation describes institutional custody and trading APIs, not self-serve retail read-only keys |
| CMC Markets | United Kingdom / Australia | No public docs | No official self-serve read-only account API documentation was verified |
| XTB | Europe | No public docs | No current official self-serve read-only API credential or account-read docs were verified |
| Monzo | United Kingdom | Unverified self-serve | `/accounts` is documented, but approval-free self-serve access and read-only scopes were not clearly established |
| bunq | Europe | Paid plan | Read-only OAuth is documented, but API access depends on eligible paid plans |
| Qonto | Europe | Unverified free access | Account reads are documented, but free, approval-free self-serve access was not clearly established |
| Tide | United Kingdom | TPP required | Account and transaction reads are Open Banking APIs that need FCA/NCA-authorised TPP enrollment |
| Stake | Australia | No public docs | No official self-serve read-only account API documentation was verified |
| Superhero | Australia | Public data only | Found docs cover public blockchain account addresses, not a brokerage customer account API |
| Sharesies | Australia / New Zealand | No public docs | No official self-serve read-only account API documentation was verified |
| EasyEquities | South Africa | No public docs | No official self-serve read-only account API documentation was verified |
| OVEX | South Africa | Unverified read-only | Dashboard key and Bearer auth are documented, but a read-only restriction and account-read schema were not verified |
| PDAX | Philippines | No public docs | No official self-serve read-only account API documentation was verified |
| CoinDeal | Global | No public docs | No qualifying official docs for an active self-serve read-only account API were verified |
| Bit4You | Belgium | No public docs | No official self-serve read-only account API documentation was verified |
| Kriptomat | Slovenia | No public docs | No official self-serve read-only account API documentation was verified |
| Wallbit | LatAm | Unverified free access | API key creation with `read` permission and balance/transaction reads are documented, but no-paid-plan and no-approval access was not established |
| Cocos Capital | Argentina | No public docs | No official self-serve read-only account API documentation was verified |
| Fintual | Chile | No public docs | No official self-serve read-only account API documentation was verified |

Note: Digital X (Mirae Asset) was checked and uses the same Digital X host and API as the built `KORBIT` connector, so it did not add a separate connector. No queued passes remain.

## Day 13 — wider global candidate pool (2026-12-29)

Queued passes to build: none. Day 13 checked a wider global pool of 48 brokers and exchanges across Asia, Europe, the Americas, the Middle East and Africa. All eight passing names were built in the same run.

### New global candidates (48 checked)

Pass and built (8):

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Giottus | `GIOTTUS` | India | pass | Official API docs at api.giottus.com: a signed-up user creates an API key with granular permissions (wallets, orders, trade history); HMAC-SHA256 over the sorted query string with `X-GIOTTUS-APIKEY`; `/api/v1/wallet`, `/api/v1/spot/trades` and `/api/v1/public/exchange/symbols` fields documented | Yes | Yes | Yes | https://api.giottus.com |
| Azbit | `AZBIT` | Global crypto exchanges | pass | Official docs and Swagger: a user creates a key in Dashboard > API settings with the User info read-only permission; `API-PublicKey`, `API-Signature` (HMAC-SHA256 over public key + URL + body + timestamp) and `API-Timestamp`; `/api/wallets/balances` and `/api/user/deals` fields documented | Yes | Yes | Yes | https://data.azbit.com/docs |
| Bequant | `BEQUANT` | Global crypto exchanges | pass | Official API v3 reference: keys are created in the dashboard or Auth API with selectable rights (Payment information; Orderbook, History, Trading balance); Basic auth with key and secret; `/api/3/wallet/balance`, `/api/3/spot/balance`, `/api/3/wallet/transactions` and futures balance fields documented | Yes | Yes | Yes | https://api.bequant.io/ |
| Pi42 | `PI42` | India | pass | Official docs at docs.pi42.com: a user creates an API key in the Pi42 app; `api-key` and `signature` (HMAC-SHA256 over query string with timestamp) headers; `/v1/wallet/futures-wallet/details`, `/v1/wallet/funding-wallet/details`, `/v1/positions/OPEN`, `/v1/user-data/trade-history` and `/v1/user-data/transaction-history` fields documented; endpoints do not need trade permission | Yes | Yes | Yes | https://docs.pi42.com/ |
| FameEX | `FAMEEX` | Global crypto exchanges | pass | Official API docs and API Management guide: a user creates a key with 2FA and permissions can be edited to reading account information; `X-CH-APIKEY`, `X-CH-TS` and `X-CH-SIGN` (HMAC-SHA256 over timestamp + method + path and query + body); `/sapi/v1/account/balance`, `/sapi/v1/myTrades` and `/sapi/v1/symbols` fields documented | Yes | Yes | Yes | https://fameexdocs.github.io/docs-v1/en/ |
| ABCEX | `ABCEX` | Global crypto exchanges | pass | Official API reference and API keys guide: a user creates a key in the profile and sets Reading level per permission category; `X-API-Key`, `X-API-Timestamp` and `X-API-Signature` (HMAC-SHA256 over timestamp + method + full path + body); account overview and `/api/v1/wallet/transactions/list/my` fields documented | Yes | Yes | Yes | https://abcex.readme.io/reference/intro |
| Paradex | `PARADEX` | Global crypto exchanges | pass | Official authentication docs: a user creates a read-only token in account settings > Key Management > Read-only tab; `Authorization: Bearer <READONLY-TOKEN>`; `/v1/balance`, `/v1/positions`, `/v1/fills` and `/v1/transactions` fields documented | Yes | Yes | Yes | https://docs.paradex.trade/docs/trading/api-authentication |
| ByteExchange | `BEXC` | Global crypto exchanges | pass | Official API getting started and docs at bexc.io: a user creates a key with Read Only or Trade permission; `X-BEXC-API-KEY`, `X-BEXC-TIMESTAMP` and `X-BEXC-SIGNATURE` (HMAC-SHA256 over timestamp + method + path and query + body hash); `/api/v1/wallet/balances`, `/api/v1/order/history` and `/api/v1/markets` documented | Yes | Yes | Yes | https://bexc.io/help/api-getting-started |

Fail / blocked (40 checked):

| Broker | Region | Result | Why |
| --- | --- | --- | --- |
| BTCC | Global | Fail | Spot API docs return 403; the futures guide is PDF only with a private heartbeat gateway, so the schema was unverified |
| Currency.com | Europe / global | Fail | The API help FAQ returns 410; a read-only key permission was not verified |
| Coinstore | Global | Fail | Read-only key permission is not documented |
| ZB.com | Global | Fail | No official read-only API docs verified |
| Bitbns | India | Fail | API docs are no longer maintained |
| Bondora | Europe | Fail | P2P lending platform, not a broker; OAuth scopes only and no account-read API was built |
| Mintos | Europe | Fail | No investor API |
| EstateGuru | Europe | Fail | No public API |
| Bux | Europe | Fail | No public API |
| Nominex | Global | Fail | Exchange closed |
| OKCoin | Global | Fail | Closed and rebranded to OKX |
| Netcoins | Canada | Fail | API token is available by support contact only |
| VirgoCX | Canada | Fail | API keys by contact only; service is paused |
| Bitaroo | Australia | Fail | Video verification and a two-business-day review are required |
| TradeZero | United States | Fail | API agreement required; no read-only scope |
| RoboMarkets | Europe | Fail | No read-only API token |
| Tokenize Xchange | Southeast Asia | Fail | API key request uses a JotForm, not self-serve |
| Unocoin | India | Fail | Single API token with no read-only permission |
| CoinSwitch PRO | India | Fail | Single Ed25519 key with no read-only permission |
| 5paisa | India | Fail | All-in-one account and request form; no read-only scope |
| ICICI Direct Breeze | India | Fail | No read-only scope |
| Kotak Neo | India | Fail | No read-only scope |
| Choice FinX | India | Fail | No read-only scope |
| Mudrex | India | Fail | One key with no read-only permission |
| TruBit | Latin America | Fail | Business API needs account-manager activation |
| Shioaji (SinoPac) | Taiwan | Fail | SDK only; no plain REST API |
| Bamboo | Southeast Asia | Fail | B2B partner API only |
| Trove Finance | Africa / global | Fail | Google Form or B2B partner onboarding |
| Chaka | Africa | Fail | B2B contact only |
| Geojit | India | Fail | No public API docs |
| Coinzix | Europe | Fail | No API docs |
| Fisco | Japan | Fail | No API docs found |
| BitStorage | Global | Fail | Old or defunct service; no current API key docs |
| FxPro | United Kingdom / global | Fail | No official self-serve read-only account API docs verified |
| Admirals | Europe | Fail | No official self-serve read-only account API docs verified |
| Pepperstone | Australia / global | Fail | No self-serve read-only account API; cTrader Open API requires an application |
| IC Markets | Australia / global | Fail | No official self-serve read-only account API docs verified |
| OctaFX | Global | Fail | No official self-serve read-only account API docs verified |
| AvaTrade | Global | Fail | No official self-serve read-only account API docs verified |
| Bilaxy | Global | Fail | No official API docs verified |

Note: `BEXC` is the exchange ByteExchange (bexc.io). The eight new connectors are read only and place no orders. Built connectors now: 130 (`DEMO` + 129 live read-only connectors); checked 375, pass 130, fail 245.

## Day 15 — recheck and wider global pool (2026-12-30)

Queued passes to build: none. Day 15 rechecked three earlier blocked names where the official docs now publish self-serve keys, read-only permissions and response schemas, and checked 8 new candidates from the named list and global crypto exchanges. All three passing names were built in the same run.

### Rechecked names now passing (3)

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| WazirX | `WAZIRX` | India | pass | Official API docs (updated Dec 2026): keys are created on the WazirX API keys page and default to Read-Only unless Spot Trade is enabled; HMAC-SHA256 query signing with `X-Api-Key`; `/sapi/v1/account`, `/sapi/v2/funds`, `/sapi/v1/crypto/withdraws` and `/sapi/v1/asset/transfer` fields documented | Yes | Yes | Yes | https://docs.wazirx.com/ |
| Foxbit | `FOXBIT` | Latin America | pass | Official REST v3 docs and OpenAPI spec: a user creates an API key on the Foxbit platform with separate read, trade, deposit and withdrawal permissions; HMAC-SHA256 over timestamp + method + path + raw query with `X-FB-ACCESS-KEY`, `X-FB-ACCESS-TIMESTAMP` and `X-FB-ACCESS-SIGNATURE`; `/rest/v3/accounts` and `/rest/v3/accounts/{currency}/transactions` schemas documented | Yes | Yes | Yes | https://docs.foxbit.com.br/rest/v3/ |
| Indodax | `INDODAX` | Southeast Asia | pass | Official Trade API v2 docs: a user creates a key at indodax.com/trade_api with the Reading (View Only) permission; `X-APIKEY` and `Sign` (HMAC-SHA256 over the query string with timestamp); `/api/v2/account`, `/api/v2/capital/deposit/hisrec` and `/api/v2/capital/withdraw/history` fields documented | Yes | Yes | Yes | https://github.com/btcid/indodax-official-api-docs |

### New candidates checked (8, all fail)

| Broker | Region | Result | Why |
| --- | --- | --- | --- |
| Scalable Capital | Europe | Fail | No official self-serve read-only account API docs verified |
| Trade Republic | Europe | Fail | No official self-serve read-only account API docs verified |
| Bourse Direct | France | Fail | No official self-serve read-only account API docs verified |
| Bolero | Belgium | Fail | No official self-serve read-only account API docs verified |
| Keytrade Bank | Belgium | Fail | No official self-serve read-only account API docs verified |
| Zoomex | Global crypto exchanges | Fail | API docs not reachable and no official read-only key docs verified |
| Coinzoom | United States | Fail | No official public self-serve read-only API docs verified |
| PrimeXBT | Global crypto exchanges | Fail | No official public self-serve read-only API docs verified |

Also probed without a new qualifying API: Kanga Exchange (redirects, key creation still unverified), Zonda (merchant keys only), Ourbit (own-account read-only balance still unconfirmed), Coinmetro (retail key flow still unverified), Bitpace and Orbix (no reachable official docs).

Note: the three passes above were earlier recorded as fail (WazirX, Foxbit, Indodax) and are moved from fail to pass. Built connectors now: 133 (`DEMO` + 132 live read-only connectors); checked 383, pass 133, fail 250.


## Day 16 — named US and global candidates (2026-12-30)

Queued passes to build: none. Day 16 checked 9 new candidates (7 named, Deriv and BuyUcoin) and built the one passing connector (`STRIKE`) in the same run. The other 8 candidates failed the rule (no documented self-serve read-only key permission, or no reachable official API docs).

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Strike | `STRIKE` | United States & Canada | pass | Official API docs: keys are created in the Strike Dashboard with selectable scopes; read scopes `partner.balances.read`, `partner.payout.read` and `partner.invoice.read` are enough; bearer token auth; `GET /v1/balances`, `GET /v1/payouts`, `GET /v1/invoices?status=PAID` | Yes (Dashboard) | Yes | Yes | https://docs.strike.me/ |

Note: Day 16 details for the 8 failing names were not preserved in the published sheet before day 17; the tally row records 9 checked, 1 pass, 8 fail. Built connectors now: 134 (`DEMO` + 133 live read-only connectors); checked 392, pass 134, fail 258.

## Day 17 — small exchanges, smaller markets and wider pool (2026-12-31)

Queued passes to build: none. Day 17 checked the named small exchanges (KCEX, VOOX, CoinUp, Bitkan, BVOX), rechecked Bitexen, and widened across exchanges not yet in this sheet (Binance.US, XBO, Kalshi, DigiFinex, Tothemoon, BitexLive), plus Africa, Central Asia, Caucasus, Central America, the Caribbean and Pacific islands. Three names passed and were built in the same run. No other new qualifying names were found in the thin regions.

### New candidates checked (11)

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Binance.US | `BINANCE_US` | United States | pass | Official API docs: API keys are created in API Management with selectable restrictions; read access is enough for account and wallet history; HMAC-SHA256 query signing with `X-MBX-APIKEY`; `GET /api/v3/account`, `GET /sapi/v1/capital/deposit/hisrec`, `GET /sapi/v1/capital/withdraw/history` | Yes (API Management) | Yes | Yes | https://docs.binance.us/ |
| XBO | `XBO` | Global crypto exchanges | pass | Official Client API docs and update (23/12/2026): keys are created and managed in Client Area API Hub with Full access or Custom permissions; Read is always included and a key that only reads balances and transactions needs Read alone; HMAC-SHA256 signing with `XBO-API-KEY`, `XBO-API-SIGN`, `XBO-API-TIMESTAMP`; `GET /v1/wallet/accounts`, `GET /v1/transactions`, `GET /v1/fiat/transactions` | Yes (Client Area API Hub) | Yes | Yes | https://docs.xbo.com/ |
| Kalshi | `KALSHI` | United States | pass | Official API docs: self-serve API keys in Account Settings (Ed25519 or RSA key pair) with scopes chosen at creation; read-only keys can hold `read::portfolio_balance` and other read scopes; signed headers `KALSHI-ACCESS-KEY`, `KALSHI-ACCESS-SIGNATURE`, `KALSHI-ACCESS-TIMESTAMP`; `GET /portfolio/balance`, `/portfolio/positions`, `/portfolio/fills`, `/portfolio/credit_history` on the read host | Yes (Account Settings) | Yes | Yes | https://docs.kalshi.com/ |
| KCEX | — | Global crypto exchanges | Fail | API docs and host return 403 or do not resolve; no official self-serve read-only account API docs verified | — | — | — | — |
| VOOX | — | Global crypto exchanges | Fail | No reachable official API docs; no self-serve read-only account API verified | — | — | — | — |
| CoinUp | — | Global crypto exchanges | Fail | Official API paths return 403 and no read-only key docs verified | — | — | — | — |
| Bitkan | — | Global crypto exchanges | Fail | Official API paths return 403 and no public read-only docs verified | — | — | — | — |
| BVOX | — | Global crypto exchanges | Fail | No public API docs found on the official site (old BitVenus docs removed) | — | — | — | — |
| DigiFinex | — | Global crypto exchanges | Fail | Docs show API key creation and a permission property, but do not publish a selectable read-only key permission | — | — | — | — |
| Tothemoon | — | Global crypto exchanges | Fail | Self-serve access/secret keys exist and HTTPS private read endpoints exist, but no selectable read-only key permission is documented | — | — | — | — |
| BitexLive | — | Global crypto exchanges | Fail | API key and secret are created from the account page, but no read-only permission is documented | — | — | — | — |

### Earlier blocked name rechecked (no tally change)

| Broker | Result | Why |
| --- | --- | --- |
| Bitexen | Stay fail | Official docs publish key generation, signing and balance/order schemas, but no read-only key permission is documented; keys have full account access |

Note: `BINANCE_US` (Binance.US) is a separate US exchange and API from `BINANCE`. `XBO` and `KALSHI` are read-only connectors and place no orders. Built connectors now: 137 (`DEMO` + 136 live read-only connectors); checked 403, pass 137, fail 266.

## Day 18 — wider exchange pool and LCX recheck (2026-12-31)

Queued passes to build: none. The named start list (Tiger, PPI, OANDA, IG, Angel One, Kiwoom, Fyers, Dhan) is already built and was not checked again; moomoo is already built. Futu remains blocked: Futu OpenAPI still needs the local OpenD gateway and SDK, not a self-serve REST or OAuth key. The day 17 blocked names KCEX, VOOX, CoinUp, Bitkan, BVOX, DigiFinex, Tothemoon, BitexLive and Bitexen were not rechecked and keep their day 17 results.

Day 18 checked 21 new candidates (3 pass, 18 fail), rechecked `LCX` (earlier fail, now pass) and rechecked `FUTU`, `POLONIEX` and `EXMO` (stay fail). Four names passed and were built in the same run: `HIBT`, `NONKYC`, `BITCOIN_DE` and `LCX`.

### New candidates checked (21)

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Hibt | `HIBT` | Global crypto exchanges | pass | Official API docs: API key created in the app API management with permissions assigned at creation; separate query and trading permissions (`220013 No query permissions`, `220014 No trading permissions`); POST form-urlencoded with `X-ACCESS-KEY`, `X-TIMESTAMP`, `X-SIGNATURE`; HMAC-SHA256 hex over ASCII-sorted parameters including `reqTime` and `timestamp`; `POST /v1/account/balance`, `POST /v1/account/bill` | Yes (app API management, query permission only) | Yes | Yes | https://apidoc.hibt.co/hibt-openapi-en |
| NonKYC | `NONKYC` | Global crypto exchanges | pass | Official REST docs: "Create an API key at Account → API. Enable only the permissions you need"; permissions `read`, `trade`, `withdraw`; `GET` endpoints require `read` permission; HMAC-SHA256 hex of `apiKey + fullUrl + body + nonce` with headers `X-API-KEY`, `X-API-NONCE`, `X-API-SIGN`; `GET /api/v2/balances`, `/getdeposits`, `/getwithdrawals`, `/account/trades` | Yes (Account → API, Read only) | Yes | Yes | https://api.nonkyc.io/ |
| Bitcoin.de | `BITCOIN_DE` | Europe | pass | Official Trading API v4 docs: keys are created under 'mein Bitcoin.de' → 'Trading-API' and can be restricted to reading own account info with only as many permissions as needed; GET signature is HMAC-SHA256 hex over `GET#<fullUrl>#<apiKey>#<nonce>#d41d8cd98f00b204e9800998ecf8427e` with headers `X-API-KEY`, `X-API-NONCE`, `X-API-SIGNATURE`; `GET /v4/account`, `GET /v4/trades` | Yes (Trading-API permissions) | Yes | Yes | https://www.bitcoin.de/de/api/tapi/doc |
| BYDFi | — | Global crypto exchanges | Fail | Official API docs blocked by Cloudflare/JS challenge; no official self-serve read-only key permission verified | — | — | — | — |
| Bitop | — | Global crypto exchanges | Fail | Official site and API docs show a seized-domain notice; no reachable official docs | — | — | — | — |
| Paymium | — | Europe | Fail | OAuth private reads are limited to fully verified and approved developers; not self-serve | — | — | — | — |
| Websea | — | Global crypto exchanges | Fail | API token and secret exist, but no read-only key permission is documented | — | — | — | — |
| SafeTrade | — | Global crypto exchanges | Fail | Official docs blocked by Cloudflare; no read-only key docs verified | — | — | — | — |
| Hata | — | Asia-Pacific | Fail | Official docs blocked by Cloudflare; no read-only key docs verified | — | — | — | — |
| AlphaX | — | Global crypto exchanges | Fail | API docs require sign-in; no public self-serve read-only docs verified | — | — | — | — |
| NBX | — | Global crypto exchanges | Fail | Official API docs blocked by Cloudflare; no read-only key docs verified | — | — | — | — |
| Bitcastle | — | Global crypto exchanges | Fail | API key/docs page returns 404; no official read-only docs verified | — | — | — | — |
| BitDelta | — | Global crypto exchanges | Fail | Official docs are a JS-only SPA with no verified read-only key docs | — | — | — | — |
| PointPay | — | Global crypto exchanges | Fail | Official docs are a JS-only SPA with no verified read-only key docs | — | — | — | — |
| ChainEx | — | Global crypto exchanges | Fail | Logistics and delivery API, not a broker or exchange account API | — | — | — | — |
| BTCBOX | — | Asia-Pacific | Fail | No reachable official self-serve read-only API docs verified | — | — | — | — |
| Globe | — | Global crypto exchanges | Fail | No reachable official self-serve read-only API docs verified | — | — | — | — |
| Metal X | — | Global crypto exchanges | Fail | No reachable official self-serve read-only API docs verified | — | — | — | — |
| Bittime | — | Southeast Asia | Fail | Official API docs exist, but do not publish a selectable read-only key permission; only a third-party guide mentions default Read-Only | — | — | — | — |
| CoinList | — | Global crypto exchanges | Fail | Exchange service ended; no active self-serve API | — | — | — | — |
| Bibox | — | Global crypto exchanges | Fail | Official docs blocked by Cloudflare and exchange status uncertain; no verified read-only key docs | — | — | — | — |

### Rechecks (no new names counted)

| Broker | Result | Why |
| --- | --- | --- |
| LCX | Moved fail → pass | Official API docs publish key/secret signing and `/api/balances`, `/api/uHistory`; the official LCX FAQ "How to Generate API Keys and Secret Keys?" says to create an API key and select Read and/or Write, so a self-serve read-only key is confirmed. Built as `LCX`. |
| Futu | Stay fail | Official Futu OpenAPI still needs the local OpenD gateway and SDK; no self-serve REST or OAuth key for retail users verified. |
| Poloniex | Stay fail | Signing and endpoints are documented, but no official self-serve read-only key permission page found. |
| EXMO | Stay fail | No official confirmation of a self-serve read-only key permission. |

Note: Day 18 new-candidate count is 21 checked = 3 pass + 18 fail. The `LCX` recheck moves one earlier fail to pass (−1 fail, +1 pass) without adding to checked. Built connectors now: 141 (`DEMO` + 140 live read-only connectors); checked 424, pass 141, fail 283.

## Day 22 — target sweep to 150 built connectors (2027-01-01)

Queued passes to build: none. Day 22 checked 7 new candidates (2 pass, 5 fail) and rechecked 7 earlier fails that now pass, adding 9 live read-only connectors in the same run. `BIT2ME`, `COINJAR`, `LONGBRIDGE`, `WALLBIT`, `OURBIT`, `GRVT` and `BRASILBITCOIN` move from fail to pass; `DIGITALSURGE` and `GATETR` are new passes. The target of 150 built connectors is reached: `DEMO` + 149 live read-only connectors. No live order is placed and nothing is wired into Qualo.

### New candidates checked (7)

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Digital Surge | `DIGITALSURGE` | Asia-Pacific | pass | Official API docs: API key created in Account Settings → API Keys with a read-only or read-and-write choice; `Authorization: Bearer`; `GET /api/private/balances/`, `GET /api/private/wallet/all-transactions/` with documented balance and transaction fields | Yes (Account Settings → API Keys, read-only choice) | Yes | Yes | https://digitalsurge.com.au/docs/guides/authentication |
| Gate TR | `GATETR` | Global crypto exchanges | pass | Separate Turkish Gate exchange with its own host `https://api.gate.tr`; official APIv4 docs: self-serve keys at gate.tr/myaccount/apiv4keys with each group set to read-only; all GET requests are read; Gate v4 HMAC-SHA512 signing; `GET /api/v4/spot/accounts`, `GET /api/v4/spot/my_trades` | Yes (APIv4 key page, read-only per group) | Yes | Yes | https://www.gate.tr/docs/developers/apiv4/ |
| Webot | — | Global crypto exchanges | Fail | Official open-api docs for US and EU say to contact the team to enable API whitelist before creating a key; not self-serve | — | — | — | https://open-api.webot.io/ |
| GroveX | — | Global crypto exchanges | Fail | Key creation is self-serve, but no specific read-only key permission is documented | — | — | — | — |
| Binance TR | — | Global crypto exchanges | Fail | Official docs do not publish a selectable read-only key permission; only say keys can be restricted to endpoint types | — | — | — | — |
| Orionx | — | Latin America | Fail | Official API tutorial lists key permissions Trade, Stats and Send; no read-only permission is documented | — | — | — | — |
| Bybit EU | — | Europe | Fail | Official EU help points to EU-specific PSD2/tax APIs; no reachable self-serve read-only account API reference verified | — | — | — | — |

### Rechecks (7 moved fail → pass, others stay fail)

| Broker | Result | Why |
| --- | --- | --- |
| Bit2Me | Moved fail → pass | Official docs: self-serve API key with Read permission; `x-api-key`, `x-nonce`, `api-signature` (Base64 HMAC-SHA512 over SHA256 of `nonce:pathWithQuery`); `GET /v1/wallet/pocket`, `GET /v3/wallet/transaction`; built as `BIT2ME`. |
| CoinJar | Moved fail → pass | Official CoinJar Exchange docs: self-serve API keys in Settings → API Keys with read scope; Bearer token; `GET /accounts`, `GET /fills`, `GET /transfers`; built as `COINJAR`. |
| Longbridge | Moved fail → pass | Official OpenAPI docs: self-serve OAuth 2.0 dynamic client registration with `account.read` and `trade.read` scopes; Bearer token; `GET /v1/asset/account`, `/v1/asset/stock`, `/v1/asset/cashflow`, `/v1/trade/execution/history`; built as `LONGBRIDGE`. |
| Wallbit | Moved fail → pass | Official docs: create an API agent in the Wallbit account with `read` permission; `X-API-Key`; `GET /api/public/v1/balance/checking`, `GET /api/public/v1/transactions`; built as `WALLBIT`. |
| Ourbit | Moved fail → pass | Official support article: each account creates personal API keys in Profile → API Management; read-only permissions cover spot and futures order and trade history; HMAC-SHA256 query signing; `GET /api/v3/account`, deposit and withdrawal history; built as `OURBIT`. |
| GRVT | Moved fail → pass | Official API setup docs: API keys created in the UI with View permission (read-only access to trading and funding accounts); login at `/auth/api_key/login` returns `gravity` cookie and account id; `POST /full/v1/account_summary`, `/positions`, `/fill_history`, `/deposit_history`, `/withdrawal_history`; built as `GRVT`. |
| Brasil Bitcoin | Moved fail → pass | Official REST v2 docs and dashboard Segurança & API key page: keys self-serve; read endpoints need only an active key; signed `X-API-KEY` and HMAC-SHA256 `SIGNATURE`; `GET /api/v2/getUserBalances`, crypto/fiat deposit and withdrawal history and `/getUserTrades`; built as `BRASILBITCOIN`. |
| OSL | Stay fail | Official introduction still says API access is a premium feature for Corporate, Institutional, Professional Investor and omnibus clients; retail is not eligible despite the read-only key toggle. |
| Uphold | Stay fail | REST API uses OAuth client credentials for businesses through the Enterprise Portal; personal API keys are not supported. |
| Kanga | Stay fail | Official API docs publish key and signature setup only; no read-only key permission is documented. |
| Coinmetro | Stay fail | Official docs do not document a self-serve read-only key flow. |
| OVEX | Stay fail | Dashboard keys and Bearer auth exist, but the API reference documents no read-only permission restriction. |
| Bitazza | Stay fail | No official self-serve read-only key permission verified. |
| Kuna | Stay fail | Official docs site is not active; no current self-serve read-only docs verified. |
| PDAX | Stay fail | API access requires institutional login/approval, not a self-serve retail key. |
| Tokocrypto | Stay fail | Official docs do not publish a selectable read-only key permission; only say keys can be restricted to endpoint types. |
| Busha | Stay fail | API is for Business accounts and payment flows, not a self-serve retail read-only account key. |
| Roqqu | Stay fail | Secret key has full access; no read-only permission is documented. |
| Bitex | Stay fail | Service migrated to HTX; no separate self-serve API remains. |
| CoinMENA | Stay fail | API docs are password protected/business-only; no public self-serve read-only docs verified. |
| ACE | Stay fail | No selectable read-only key permission documented. |
| Cointree | Stay fail | No official API docs found. |

Note: Day 22 new-candidate count is 7 checked = 2 pass + 5 fail. Seven rechecks move earlier fails to pass (−7 fail, +7 pass) without adding to checked. Built connectors now: 150 (`DEMO` + 149 live read-only connectors); checked 431, pass 150, fail 281; queued 0.

## Day 23 — wider sweep beyond the 431 already scanned (2027-01-02)

Queued passes to build: none. Day 23 checked 225 new names not in this sheet (US/Canada, UK/Europe, Asia-Pacific, India/Middle East/Africa, Latin America, global CEX, perp/prediction venues, and personal-token bank APIs), applying the same strict rule. 12 passed and were built in the same run; 2 research passes (Cosmic Trade, Aster) were dropped at implementation verification and count as fail; 40 near-misses and 171 fails also count as fail. Day 23 icons are SVG monograms (`assets/icons/<ID>.svg`) instead of PNG logos. No live order is placed and nothing is wired into Qualo.

### Built in day 23 (12)

| Broker | Id | Region | Result | Why | Self-serve auth | Write (docs) | Built | Docs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Aries | `ARIES` | United States | pass | Personal-token OAuth2 client, client-credentials grant, scopes `account:information`/`position:information`/`order:information` separate from `order:execution`, no API fee; accounts, balance, positions, order history (transactions = executed orders only, 90-day cap) | Yes (Client Center > API) | Yes | Yes | https://www.aries.com/docs/api-reference/oauth2/client-credentials |
| Paysera | `PAYSERA` | Europe | pass | Personal access token, free and self-service, `accounts:read`/`statements:read` separate from transfer write scopes; full-balance and statements (account number is a credential, no list-accounts endpoint) | Yes (online banking) | Yes | Yes | https://developers.paysera.com/guides/personal-access-token |
| Binance TH | `BINANCE_TH` | Thailand | pass | Separate Thai exchange, `https://api.binance.th`, Read-only scope separate from Trading; accountV2 balances, deposit/withdraw history, userTrades with optional symbol | Yes (API Management) | Yes | Yes | https://www.binance.th/api-docs/en/ |
| OKX TR | `OKX_TR` | Turkey | pass | Turkey host `https://tr.okx.com` confirmed in TR docs, Read permission separate from Trade/Withdraw; account balance and spot fills history | Yes (my-api page) | Yes | Yes | https://tr.okx.com/docs-v5/en/ |
| KuCoin TR | `KUCOIN_TR` | Turkey | pass | Separate deployment `https://api.kucoin.tr`, General permission for accounts/ledgers/withdrawals separate from Spot Trading/Transfer | Yes | Yes | Yes | https://www.kucoin.tr/docs/rest/account/basic-info/get-account-list-spot-margin-trade_hf |
| Bybit TR | `BYBIT_TR` | Turkey | pass | Turkey host `https://api.bybit.tr`, self-serve keys at bybit.tr, `readOnly=1` documented; unified wallet/funding balances and transaction log | Yes (bybit.tr API management) | Yes | Yes | https://bybit-exchange.github.io/docs/v5/guide |
| CoinCatch | `COINCATCH` | Global crypto exchanges | pass | Read-Only permission default/mandatory, separate from Trade/Transfer/Withdraw; spot assets and bills | Yes | Yes | Yes | https://coincatch.github.io/github.io/en/spot/ |
| FMFW.io | `FMFW` | Global crypto exchanges | pass | Self-serve keys with distinct access rights; "Orderbook, History, Trading balance" separate from order placement/withdrawal; spot/wallet balances and trade history (Basic auth) | Yes (API Settings) | Yes | Yes | https://api.fmfw.io/ |
| YoBit | `YOBIT` | Global crypto exchanges | pass | Info privilege separate from trade/withdraw; connector rejects keys with trade/withdraw rights; getInfo balances and TradeHistory | Yes | Yes | Yes | https://yobit.net/en/api |
| Extended | `EXTENDED` | Global crypto exchanges | pass | Per-sub-account API key is read-only by design (writes also need Stark signature, which the connector rejects holding); balance, positions, trades, asset operations | Yes (API management) | Yes | Yes | https://api.docs.extended.exchange/ |
| Lighter | `LIGHTER` | Global crypto exchanges | pass | Self-serve `ro:` read-only tokens with read scopes only; connector accepts only `ro:` tokens and rejects trading keys/expired tokens; account, positions, history | Yes (read-only tokens page) | Yes | Yes | https://docs.lighter.xyz/developers/integration-guides/api-keys |
| Novig | `NOVIG` | United States | pass | Self-serve signed keys, `management::read` scope verified in connect and over-privileged keys rejected; subaccount balances, positions, fills, ledger (location checks can return 451) | Yes (Profile > Settings > Novig API) | Yes | Yes | https://docs.novig.com/api/api-keys |

### Research passes dropped at implementation (2, count as fail)

| Broker | Result | Why |
| --- | --- | --- |
| Cosmic Trade | Fail | Official docs verify self-serve read/trade permissions, no withdrawal permission and exact signing, but publish no response field names or examples for account/balances/positions/trades/statement — mapping would be invented. Revisit if response schemas are published. |
| Aster | Fail | V3 agent-wallet read-only flags are documented, but EIP-712 signing needs Keccak-256 + secp256k1 recovery, not portable with node:crypto alone across Node >=20 and no runtime dependency is approved. Revisit if a signing dependency is approved or engines move to Node >=24. Deposit also required for V3. |

### Near-misses (40, count as fail)

Business/admin-only or paid-plan or unverified-read-only names that came close: Mercury, Brex, Ramp (US business fintech, admin tokens, not personal retail; Ramp free/API agreement also unverified); Composer, Fennel (API requires paid plan); Prosper Investor API (no read-only scope, stale docs); Polymarket US (retail key has no read-only scope, scoped API is institutional); Bullish (qualified-investor leaning, read-only evidence conflicting, schemas unverified); SpectroCoin (read scopes documented, no official free confirmation); Firi (retail self-serve/read-only/free unverified); Exante (EUR 50,000 deposit + pricing discussion); InCred Money Broking (fixed `orders holdings` scope); Shark Exchange (read-only/free not officially documented); Investec Private Banking (private-banking, paid account, JS-blocked reference); Airtm (enterprise/B2B, sales-quoted fees); BitcoinToYou, FlowBTC, SouthXchange (official self-serve/read-only/free unverified); P2PB2B, Remitano (no documented selectable read-only permission); Orderly Network (read scope enforcement not confirmed in production); ApeX Omni, Aevo, edgeX (API-key-alone write capability not ruled out / read-only undocumented); Derive (official session-key scope table unverified); Hyperliquid, dYdX v4, Vertex, Drift, GMX, Nado, Ostium, Pacifica, Avantis (wallet/agent signing or public reads only, no read-only key/scope); Polymarket international, Manifold, Limitless, Myriad, ProphetX (trading-capable keys, no read-only scope); Betfair Exchange (read-only live key not permitted, live activation fee/approval); Up Bank (personal access token with no selectable read-only scope).

### Fails (171, by category)

- **US & Canada (36):** Wealthsimple, SoFi Invest, Firstrade, Fidelity, Vanguard, Merrill Edge, Betterment, Wealthfront, M1 Finance, Acorns, TD Direct Investing, RBC Direct Investing, BMO InvestorLine, Scotia iTRADE, Qtrade, National Bank Direct Brokerage, CI Direct Trading, CI Direct Investing, Neo Financial, KOHO, Tangerine, EQ Bank, Varo, SogoTrade, Zacks Trade (no official public retail API/key); Ally Invest (legacy API retired); Robinhood equities (crypto-only REST already built, equities MCP-only); Chime, Relay (partner/MCP only); FOREX.com, Lightspeed, Cobra Trading (application/certification, not self-serve); Ironbeam, NinjaTrader, AMP Futures, Optimus Futures (paid API/data fees or funded minimums).
- **UK & Europe (31):** Bankera, Coinhouse, Safello, Shares, justTRADE (corporate/partner/B2B); Darwinex, Coinmerce, Young Platform, BISON, Coinmotion, Freetrade, flatex, MeDirect, MyInvestor, Plus500, City Index, Monese, Bitstack, Genome, 21bitcoin, Coinfinity, Relai (no official retail read-only API/token verified); Lightyear (MCP only); Finst (officially no API); Fineco, N26, Lunar, Kroo, Zopa (PSD2/TPP licence only); Vivid, Smartbroker+ (paid plan required).
- **Asia-Pacific (18):** DMM Bitcoin, HKVAEX, Elbaite, Easy Crypto NZ (defunct/closed/ended); HOYA BIT, Rybit, PantherTrade, Triv, SINEGY, ONUS, Flybit, BitPrime, Caleb & Brown, SelfWealth, SBI Securities, Rakuten Securities (no public self-serve read-only API verified); Syfe, Pearler (no API / MCP only).
- **India/Middle East/Africa (21):** KoinBX (public data only), SunCrypto, Revix/Altify, Lemonn, BlinkX, Flitpay, Jainam, Axis Direct, Bajaj Broking, Bits of Gold, Derayah, Hisa, Bitsika (no retail self-serve read-only API, partner/approval, or unverified); M2, Koinim (discontinued/liquidation); Fasset (enterprise B2B); BuyCoins (email application); Baraka, Thndr, Sarwa (MCP/private only); ProStocks (paid API subscription + approval).
- **Latin America (33):** Coinext, Biscoint, ArgenBTC, Tauros, Volabit, BitInka (closed/defunct); Walltime, Bitcambio, XP Investimentos, Toro, SatoshiTango, ChileBit, Balanz, Bull Market Brokers, Fiwind, Let'sBit, GBM, Kuspit, Fluyez, Tyba, Wenia, Littio, Racional, Vest, Reserve/RPay, Decrypto (no official retail read-only API verified); BTG Pactual, Warren, Banco Inter (business/partner/paid); Trii, Hapi, Nubank (MCP/aggregator only); Mercado Pago (merchant APIs, no personal balance API).
- **Global CEX (8):** Aibit, Exrates (no documented official API); Margex, StormGain, BKEX, Coinflare (defunct/wind-down/warnings); CREX24 (docs unverifiable); Mercoin (no public personal API).
- **Derivatives/prediction (6):** Smarkets (approval + fee), Matchbook (session token, metered pricing), PredictIt (public data only), Bitnomial, ForecastEx (institutional/FCM paths), Vest Markets (docs not yet available).
- **Banks/personal-token (18):** Grasshopper Bank, Bank of London, Holvi, Kontist, PiggyVest, Cowrywise, Risevest, Mashreq (business/partner APIs); InvestEngine, Endowus, StashAway, Kernel Wealth, Plum, Kuvera, Rakuten Bank, Wio Bank (no public personal API/token); PeerBerry (unofficial private endpoints); Finary (MCP/unofficial only).

Note: Day 23 count is 225 checked = 12 pass + 213 fail (40 near-misses + 171 fails + 2 dropped research passes). Built connectors now: 162 (`DEMO` + 161 live read-only connectors); checked 656, pass 162, fail 494; queued 0.

import { ConnectorRegistry } from '../core/registry.js';
import { AlpacaConnector } from './alpaca/index.js';
import { AngelOneConnector } from './angelone/index.js';
import { BackpackConnector } from './backpack/index.js';
import { BinanceConnector } from './binance/index.js';
import { BitfinexConnector } from './bitfinex/index.js';
import { BitflyerConnector } from './bitflyer/index.js';
import { BitgetConnector } from './bitget/index.js';
import { BithumbConnector } from './bithumb/index.js';
import { BitmartConnector } from './bitmart/index.js';
import { BitstampConnector } from './bitstamp/index.js';
import { BtcMarketsConnector } from './btcmarkets/index.js';
import { BybitConnector } from './bybit/index.js';
import { CapitalComConnector } from './capitalcom/index.js';
import { ClearConnector } from './clear/index.js';
import { CoinbaseConnector } from './coinbase/index.js';
import { CoincheckConnector } from './coincheck/index.js';
import { CoinoneConnector } from './coinone/index.js';
import { CryptoComConnector } from './cryptocom/index.js';
import { DemoConnector } from './demo/index.js';
import { DeribitConnector } from './deribit/index.js';
import { EtoroConnector } from './etoro/index.js';
import { FioConnector } from './fio/index.js';
import { FreedomConnector } from './freedom/index.js';
import { GateioConnector } from './gateio/index.js';
import { GeminiConnector } from './gemini/index.js';
import { GenericBrokerConnector } from './generic/index.js';
import { HtxConnector } from './htx/index.js';
import { IgConnector } from './ig/index.js';
import { IndexaConnector } from './indexa/index.js';
import { IndependentReserveConnector } from './independentreserve/index.js';
import { InteractiveBrokersConnector } from './interactive-brokers/index.js';
import { KiwoomConnector } from './kiwoom/index.js';
import { KorbitConnector } from './korbit/index.js';
import { KrakenConnector } from './kraken/index.js';
import { KuCoinConnector } from './kucoin/index.js';
import { LbankConnector } from './lbank/index.js';
import { MexcConnector } from './mexc/index.js';
import { MoomooConnector } from './moomoo/index.js';
import { NdaxConnector } from './ndax/index.js';
import { OandaConnector } from './oanda/index.js';
import { OkxConnector } from './okx/index.js';
import { PhemexConnector } from './phemex/index.js';
import { PpiConnector } from './ppi/index.js';
import { PublicConnector } from './public/index.js';
import { QuestradeConnector } from './questrade/index.js';
import { TradeStationConnector } from './tradestation/index.js';
import { TradierConnector } from './tradier/index.js';
import { TigerConnector } from './tiger/index.js';
import { TastytradeConnector } from './tastytrade/index.js';
import { Trading212Connector } from './trading212/index.js';
import { UpbitConnector } from './upbit/index.js';
import { UpstoxConnector } from './upstox/index.js';
import { WebullConnector } from './webull/index.js';
import { XtConnector } from './xt/index.js';
import { ZerodhaConnector } from './zerodha/index.js';
import { BitbankConnector } from './bitbank/index.js';
import { DhanConnector } from './dhan/index.js';
import { FyersConnector } from './fyers/index.js';
import { GmocoinConnector } from './gmocoin/index.js';
import { TradejiniConnector } from './tradejini/index.js';
import { PocketfulConnector } from './pocketful/index.js';
import { LunoConnector } from './luno/index.js';
import { BitsoConnector } from './bitso/index.js';
import { ParibuConnector } from './paribu/index.js';
import { CoindcxConnector } from './coindcx/index.js';
import { BtcturkConnector } from './btcturk/index.js';
import { ValrConnector } from './valr/index.js';
import { CoinspotConnector } from './coinspot/index.js';
import { BitpandaConnector } from './bitpanda/index.js';
import { RevolutxConnector } from './revolutx/index.js';
import { RobinhoodCryptoConnector } from './robinhood/index.js';
import { MercadoBitcoinConnector } from './mercadobitcoin/index.js';
import { BitvavoConnector } from './bitvavo/index.js';
import { StoxkartConnector } from './stoxkart/index.js';
import { SmcConnector } from './smc/index.js';
import { TradesmartConnector } from './tradesmart/index.js';
import { FuturaConnector } from './futura/index.js';
import { HitbtcConnector } from './hitbtc/index.js';
import { CoinmateConnector } from './coinmate/index.js';
import { CoinexConnector } from './coinex/index.js';
import { WhitebitConnector } from './whitebit/index.js';
import { BitkubConnector } from './bitkub/index.js';
import { AltcointraderConnector } from './altcointrader/index.js';
import { SwyftxConnector } from './swyftx/index.js';
import { FivewestConnector } from './fivewest/index.js';
import { PionexConnector } from './pionex/index.js';
import { ToobitConnector } from './toobit/index.js';
import { HashkeyConnector } from './hashkey/index.js';
import { CexioConnector } from './cexio/index.js';
import { BitmexConnector } from './bitmex/index.js';
import { DeltaConnector } from './delta/index.js';
import { NovadaxConnector } from './novadax/index.js';
import { MaxConnector } from './max/index.js';
import { IcrypexConnector } from './icrypex/index.js';
import { ZaifConnector } from './zaif/index.js';
import { BitoproConnector } from './bitopro/index.js';
import { BtseConnector } from './btse/index.js';
import { BlofinConnector } from './blofin/index.js';
import { ZebpayConnector } from './zebpay/index.js';
import { RipioConnector } from './ripio/index.js';
import { BudaConnector } from './buda/index.js';
import { DeepcoinConnector } from './deepcoin/index.js';
import { OkjConnector } from './okj/index.js';
import { BitrueConnector } from './bitrue/index.js';
import { CryptoMktConnector } from './cryptomkt/index.js';
import { GopaxConnector } from './gopax/index.js';
import { WooxConnector } from './woox/index.js';
import { BitunixConnector } from './bitunix/index.js';
import { CointrConnector } from './cointr/index.js';
import { BittradeConnector } from './bittrade/index.js';
import { CoinsphConnector } from './coinsph/index.js';
import { BitoasisConnector } from './bitoasis/index.js';
import { HotcoinConnector } from './hotcoin/index.js';
import { CoinwConnector } from './coinw/index.js';
import { BingxConnector } from './bingx/index.js';
import { LatokenConnector } from './latoken/index.js';
import { BiconomyConnector } from './biconomy/index.js';
import { BigoneConnector } from './bigone/index.js';
import { WeexConnector } from './weex/index.js';
import { UpbitSgConnector } from './upbitsg/index.js';
import { UpbitIdConnector } from './upbitid/index.js';
import { UpbitThConnector } from './upbitth/index.js';
import { StarlingConnector } from './starling/index.js';
import { GiottusConnector } from './giottus/index.js';
import { AzbitConnector } from './azbit/index.js';
import { BequantConnector } from './bequant/index.js';
import { Pi42Connector } from './pi42/index.js';
import { FameexConnector } from './fameex/index.js';
import { AbcexConnector } from './abcex/index.js';
import { ParadexConnector } from './paradex/index.js';
import { BexcConnector } from './bexc/index.js';
import { WazirxConnector } from './wazirx/index.js';
import { FoxbitConnector } from './foxbit/index.js';
import { IndodaxConnector } from './indodax/index.js';
import { StrikeConnector } from './strike/index.js';
import { BinanceUsConnector } from './binanceus/index.js';
import { XboConnector } from './xbo/index.js';
import { KalshiConnector } from './kalshi/index.js';
import { HibtConnector } from './hibt/index.js';
import { NonKycConnector } from './nonkyc/index.js';
import { BitcoinDeConnector } from './bitcoinde/index.js';
import { LcxConnector } from './lcx/index.js';
import { Bit2MeConnector } from './bit2me/index.js';
import { CoinJarConnector } from './coinjar/index.js';
import { LongbridgeConnector } from './longbridge/index.js';
import { DigitalSurgeConnector } from './digitalsurge/index.js';
import { WallbitConnector } from './wallbit/index.js';
import { GrvtConnector } from './grvt/index.js';
import { OurbitConnector } from './ourbit/index.js';
import { GateTrConnector } from './gatetr/index.js';
import { BrasilBitcoinConnector } from './brasilbitcoin/index.js';
import { AriesConnector } from './aries/index.js';
import { PayseraConnector } from './paysera/index.js';
import { BinanceThConnector } from './binanceth/index.js';
import { OkxTrConnector } from './okxtr/index.js';
import { KuCoinTrConnector } from './kucointr/index.js';
import { BybitTrConnector } from './bybittr/index.js';
import { CoinCatchConnector } from './coincatch/index.js';
import { FmfwConnector } from './fmfw/index.js';
import { YoBitConnector } from './yobit/index.js';
import { ExtendedConnector } from './extended/index.js';
import { LighterConnector } from './lighter/index.js';
import { NovigConnector } from './novig/index.js';

/** Registry with the connectors shipped in this package. Adding a broker adds one folder and one line here. */
export function createDefaultRegistry(): ConnectorRegistry {
  return new ConnectorRegistry()
    .register(new DemoConnector())
    .register(new Trading212Connector())
    .register(new EtoroConnector())
    .register(new AlpacaConnector())
    .register(new InteractiveBrokersConnector())
    .register(new QuestradeConnector())
    .register(new CoinbaseConnector())
    .register(new MoomooConnector())
    .register(new BinanceConnector())
    .register(new KrakenConnector())
    .register(new TradeStationConnector())
    .register(new TradierConnector())
    .register(new UpstoxConnector())
    .register(new WebullConnector())
    .register(new ZerodhaConnector())
    .register(new ClearConnector())
    .register(new TigerConnector())
    .register(new OandaConnector())
    .register(new IgConnector())
    .register(new AngelOneConnector())
    .register(new KiwoomConnector())
    .register(new PpiConnector())
    .register(new OkxConnector())
    .register(new BybitConnector())
    .register(new BitflyerConnector())
    .register(new GeminiConnector())
    .register(new BtcMarketsConnector())
    .register(new BitstampConnector())
    .register(new BitfinexConnector())
    .register(new KuCoinConnector())
    .register(new GateioConnector())
    .register(new CryptoComConnector())
    .register(new BitgetConnector())
    .register(new MexcConnector())
    .register(new HtxConnector())
    .register(new UpbitConnector())
    .register(new BithumbConnector())
    .register(new CoinoneConnector())
    .register(new KorbitConnector())
    .register(new CoincheckConnector())
    .register(new BackpackConnector())
    .register(new DeribitConnector())
    .register(new BitmartConnector())
    .register(new LbankConnector())
    .register(new XtConnector())
    .register(new PhemexConnector())
    .register(new IndependentReserveConnector())
    .register(new PublicConnector())
    .register(new TastytradeConnector())
    .register(new CapitalComConnector())
    .register(new NdaxConnector())
    .register(new FreedomConnector())
    .register(new FioConnector())
    .register(new IndexaConnector())
    .register(new DhanConnector())
    .register(new FyersConnector())
    .register(new TradejiniConnector())
    .register(new BitbankConnector())
    .register(new GmocoinConnector())
    .register(new PocketfulConnector())
    .register(new LunoConnector())
    .register(new BitsoConnector())
    .register(new ParibuConnector())
    .register(new CoindcxConnector())
    .register(new BtcturkConnector())
    .register(new ValrConnector())
    .register(new CoinspotConnector())
    .register(new BitpandaConnector())
    .register(new RevolutxConnector())
    .register(new RobinhoodCryptoConnector())
    .register(new MercadoBitcoinConnector())
    .register(new BitvavoConnector())
    .register(new StoxkartConnector())
    .register(new SmcConnector())
    .register(new TradesmartConnector())
    .register(new FuturaConnector())
    .register(new HitbtcConnector())
    .register(new CoinmateConnector())
    .register(new CoinexConnector())
    .register(new WhitebitConnector())
    .register(new BitkubConnector())
    .register(new AltcointraderConnector())
    .register(new SwyftxConnector())
    .register(new FivewestConnector())
    .register(new PionexConnector())
    .register(new ToobitConnector())
    .register(new HashkeyConnector())
    .register(new CexioConnector())
    .register(new BitmexConnector())
    .register(new DeltaConnector())
    .register(new NovadaxConnector())
    .register(new MaxConnector())
    .register(new IcrypexConnector())
    .register(new ZaifConnector())
    .register(new BitoproConnector())
    .register(new BtseConnector())
    .register(new BlofinConnector())
    .register(new ZebpayConnector())
    .register(new RipioConnector())
    .register(new BudaConnector())
    .register(new DeepcoinConnector())
    .register(new OkjConnector())
    .register(new BitrueConnector())
    .register(new CryptoMktConnector())
    .register(new GopaxConnector())
    .register(new WooxConnector())
    .register(new BitunixConnector())
    .register(new CointrConnector())
    .register(new BittradeConnector())
    .register(new CoinsphConnector())
    .register(new BitoasisConnector())
    .register(new HotcoinConnector())
    .register(new CoinwConnector())
    .register(new BingxConnector())
    .register(new LatokenConnector())
    .register(new BiconomyConnector())
    .register(new BigoneConnector())
    .register(new WeexConnector())
    .register(new UpbitSgConnector())
    .register(new UpbitIdConnector())
    .register(new UpbitThConnector())
    .register(new StarlingConnector())
    .register(new GiottusConnector())
    .register(new AzbitConnector())
    .register(new BequantConnector())
    .register(new Pi42Connector())
    .register(new FameexConnector())
    .register(new AbcexConnector())
    .register(new ParadexConnector())
    .register(new BexcConnector())
    .register(new WazirxConnector())
    .register(new FoxbitConnector())
    .register(new IndodaxConnector())
    .register(new StrikeConnector())
    .register(new BinanceUsConnector())
    .register(new XboConnector())
    .register(new KalshiConnector())
    .register(new HibtConnector())
    .register(new NonKycConnector())
    .register(new BitcoinDeConnector())
    .register(new LcxConnector())
    .register(new Bit2MeConnector())
    .register(new CoinJarConnector())
    .register(new LongbridgeConnector())
    .register(new DigitalSurgeConnector())
    .register(new WallbitConnector())
    .register(new GrvtConnector())
    .register(new OurbitConnector())
    .register(new GateTrConnector())
    .register(new BrasilBitcoinConnector())
    .register(new AriesConnector())
    .register(new PayseraConnector())
    .register(new BinanceThConnector())
    .register(new OkxTrConnector())
    .register(new KuCoinTrConnector())
    .register(new BybitTrConnector())
    .register(new CoinCatchConnector())
    .register(new FmfwConnector())
    .register(new YoBitConnector())
    .register(new ExtendedConnector())
    .register(new LighterConnector())
    .register(new NovigConnector());
}

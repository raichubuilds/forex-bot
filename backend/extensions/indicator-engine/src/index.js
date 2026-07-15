import axios from 'axios';
import { RSI, MACD, EMA, ATR, BollingerBands, Stochastic } from 'technicalindicators';

// ============================================================
//  ALGO V3 - Smart Money & Price Action Motoru
//  Swing High/Low, Order Block, EMA Cloud, Volume Spike,
//  Stochastic RSI, Bollinger Squeeze ve sinyal birleştirme
// ============================================================

// --------------- YARDIMCI FONKSİYONLAR ---------------

/**
 * Swing High: Son N mumda yerel tepeyi (direnç) bul.
 * Bir mum, solundaki ve sağındaki "lookback" adet mumdan yüksekse Swing High'dır.
 */
function findSwingHigh(highs, lookback = 5) {
    let swingHigh = null;
    for (let i = highs.length - 1 - lookback; i >= lookback; i--) {
        let isSwing = true;
        for (let j = 1; j <= lookback; j++) {
            if (highs[i] <= highs[i - j] || highs[i] <= highs[i + j]) {
                isSwing = false;
                break;
            }
        }
        if (isSwing) { swingHigh = highs[i]; break; }
    }
    return swingHigh;
}

/**
 * Swing Low: Son N mumda yerel dibi (destek) bul.
 */
function findSwingLow(lows, lookback = 5) {
    let swingLow = null;
    for (let i = lows.length - 1 - lookback; i >= lookback; i--) {
        let isSwing = true;
        for (let j = 1; j <= lookback; j++) {
            if (lows[i] >= lows[i - j] || lows[i] >= lows[i + j]) {
                isSwing = false;
                break;
            }
        }
        if (isSwing) { swingLow = lows[i]; break; }
    }
    return swingLow;
}

/**
 * Order Block Tespiti: Güçlü bir düşüş/yükselişten önceki son ters mumu bul.
 * Kurumsal yatırımcının (Smart Money) emir girdiği bölge olarak kabul edilir.
 */
function findOrderBlock(opens, closes, highs, lows, direction = 'bullish') {
    // Son 30 muma bak
    const len = opens.length;
    const lookRange = Math.min(30, len);

    for (let i = len - 2; i >= len - lookRange; i--) {
        const isBullishCandle = closes[i] > opens[i];
        const isBearishCandle = closes[i] < opens[i];
        const bodySize = Math.abs(closes[i] - opens[i]);
        
        // Sonraki mumun gövdesi bu mumun 2 katından büyük mü? (Güçlü hareket)
        const nextBodySize = Math.abs(closes[i + 1] - opens[i + 1]);
        
        if (direction === 'bullish' && isBearishCandle && nextBodySize > bodySize * 1.5) {
            // Düşüş mumunun ardından güçlü yükseliş = Bullish Order Block
            if (closes[i + 1] > opens[i + 1]) {
                return { type: 'BULLISH_OB', price: lows[i], high: highs[i] };
            }
        }
        if (direction === 'bearish' && isBullishCandle && nextBodySize > bodySize * 1.5) {
            // Yükseliş mumunun ardından güçlü düşüş = Bearish Order Block
            if (closes[i + 1] < opens[i + 1]) {
                return { type: 'BEARISH_OB', price: highs[i], low: lows[i] };
            }
        }
    }
    return null;
}

/**
 * Volume Spike: Anlık hacim, son 20 mumun ortalama hacminin 1.5 katından fazla mı?
 */
function detectVolumeSpike(volumes, multiplier = 1.5) {
    if (!volumes || volumes.length < 21) return false;
    const recentVols = volumes.slice(-21, -1); // Son 20 mum (mevcut hariç)
    const avgVolume = recentVols.reduce((a, b) => a + b, 0) / recentVols.length;
    const currentVolume = volumes[volumes.length - 1];
    return currentVolume > avgVolume * multiplier;
}

/**
 * Bollinger Band Pozisyonu: Fiyat bandın neresinde?
 */
function getBollingerPosition(close, upper, lower, middle) {
    if (close >= upper) return 'ABOVE_UPPER'; // Aşırı alım bölgesi
    if (close <= lower) return 'BELOW_LOWER'; // Aşırı satım bölgesi
    if (close > middle) return 'UPPER_HALF';
    return 'LOWER_HALF';
}

/**
 * Algo V3 Benzeri Sinyal Üretici:
 * Tüm indikatörleri birleştirip STRONG_BUY, BUY, NEUTRAL, SELL, STRONG_SELL sinyali ve gücü (1-10) üretir.
 */
function generateAlgoSignal(params) {
    const { emaTrend, rsi, macdHist, bollingerPos, volumeSpike, 
            stochK, stochD, orderBlock, currentPrice, swingHigh, swingLow } = params;
    
    let bullPoints = 0;
    let bearPoints = 0;

    // 1. EMA Cloud Trendi (Ağırlık: 2)
    if (emaTrend === 'UPTREND') bullPoints += 2;
    else if (emaTrend === 'DOWNTREND') bearPoints += 2;

    // 2. RSI Durumu (Ağırlık: 1.5)
    if (rsi < 30) bullPoints += 1.5;       // Aşırı satım -> Dönüş beklenir
    else if (rsi < 45) bullPoints += 0.5;
    else if (rsi > 70) bearPoints += 1.5;   // Aşırı alım -> Dönüş beklenir
    else if (rsi > 55) bearPoints += 0.5;

    // 3. MACD Histogramı (Ağırlık: 1.5)
    if (macdHist > 0) bullPoints += 1.5;
    else if (macdHist < 0) bearPoints += 1.5;

    // 4. Bollinger Band Pozisyonu (Ağırlık: 1)
    if (bollingerPos === 'BELOW_LOWER') bullPoints += 1;   // Alt banda değdi -> Dönüş
    else if (bollingerPos === 'ABOVE_UPPER') bearPoints += 1;

    // 5. Volume Spike (Ağırlık: 1)
    if (volumeSpike) {
        // Hacim patlaması trendin yönünü güçlendirir
        if (bullPoints > bearPoints) bullPoints += 1;
        else bearPoints += 1;
    }

    // 6. Stochastic RSI Kesişimi (Ağırlık: 1)
    if (stochK < 20 && stochK > stochD) bullPoints += 1;    // Aşırı satımda yukarı kesiş
    else if (stochK > 80 && stochK < stochD) bearPoints += 1; // Aşırı alımda aşağı kesiş

    // 7. Order Block Yakınlığı (Ağırlık: 1.5)
    if (orderBlock) {
        if (orderBlock.type === 'BULLISH_OB') {
            const distance = Math.abs(currentPrice - orderBlock.price) / currentPrice;
            if (distance < 0.003) bullPoints += 1.5; // Fiyat OB'ye %0.3 yakınsa
        } else if (orderBlock.type === 'BEARISH_OB') {
            const distance = Math.abs(currentPrice - orderBlock.price) / currentPrice;
            if (distance < 0.003) bearPoints += 1.5;
        }
    }

    // 8. Swing Support/Resistance Yakınlığı (Ağırlık: 1)
    if (swingLow && currentPrice) {
        const distToSupport = Math.abs(currentPrice - swingLow) / currentPrice;
        if (distToSupport < 0.002) bullPoints += 1; // Desteğe yakın -> Al beklentisi
    }
    if (swingHigh && currentPrice) {
        const distToResist = Math.abs(currentPrice - swingHigh) / currentPrice;
        if (distToResist < 0.002) bearPoints += 1; // Dirence yakın -> Sat beklentisi
    }

    // TOPLAM PUAN -> SİNYAL
    const totalBull = bullPoints;
    const totalBear = bearPoints;
    const netScore = totalBull - totalBear; // Pozitif = Bullish, Negatif = Bearish

    // Güç: 1-10 arası (Maksimum puan yaklaşık 11)
    const strength = Math.min(10, Math.round(Math.abs(netScore)));

    let signal;
    if (netScore >= 5) signal = 'STRONG_BUY';
    else if (netScore >= 2) signal = 'BUY';
    else if (netScore <= -5) signal = 'STRONG_SELL';
    else if (netScore <= -2) signal = 'SELL';
    else signal = 'NEUTRAL';

    return { signal, strength, bullPoints: totalBull, bearPoints: totalBear };
}


// ============================================================
//  ANA HOOK KODU
// ============================================================
// Takip edilecek semboller — modül seviyesinde tanımlandı
const symbols = ['OANDA:EUR_USD', 'OANDA:GBP_USD', 'OANDA:XAU_USD', 'OANDA:WTICO_USD', 'OANDA:NAS100_USD'];

export default ({ schedule }, { env, services, logger, database, getSchema }) => {
    const { ItemsService } = services;

    // Her 1 dakikada bir çalışır (Directus schedule cron — setInterval kullanılmıyor)
    schedule('*/1 * * * *', async () => {
        logger.info('[Algo V3] Indicator Engine tetiklendi, mum verileri cekiliyor...');
        const finnhubKey = env.FINNHUB_API_KEY;
        const openRouterKey = env.OPENROUTER_API_KEY;
        if (!finnhubKey || !openRouterKey) {
            logger.warn('[Algo V3] Gerekli API anahtarlari (Finnhub veya OpenRouter) eksik!');
            return;
        }

        const currentSchema = await getSchema({ database });
        const currentDb = database;
        const settingsService = new ItemsService('general_settings', { schema: currentSchema, knex: currentDb });
        const logsService = new ItemsService('indicator_logs', { schema: currentSchema, knex: currentDb });

        let settings;
        try { settings = (await settingsService.readByQuery({ limit: 1 }))[0]; } catch(e) { return; }
        if (!settings) return;

        const indicatorModel = settings.indicator_ai_model || 'openai/gpt-4o-mini';
        const twelveDataKey = env.TWELVE_DATA_API_KEY || 'demo';

        for (const symbol of symbols) {
                try {
                    // ---- 1. TWELVE DATA'DAN MUM VERİSİ ÇEK (1 Dakikalık, son 100 mum) ----
                    // Twelve Data: ücretsiz plan destekli, forex için EUR/USD formatı kullanılır
                    const tdSymbol = symbol.replace('OANDA:', '').replace('_', '/');
                      let candleRes;
                      try {
                          candleRes = await axios.get(
                              `https://api.twelvedata.com/time_series?symbol=${tdSymbol}&interval=1min&outputsize=100&apikey=${twelveDataKey}`
                          );
                      } catch (apiErr) {
                          if (apiErr.response && apiErr.response.status === 404) {
                              // TwelveData bu sembolu desteklemiyor (Orn: Emtia, Endeksler ucretsiz planda yok)
                              continue;
                          }
                          throw apiErr;
                      }

                    if (candleRes.data.status !== 'ok' || !candleRes.data.values || candleRes.data.values.length < 30) {
                        logger.warn(`[Algo V3] ${symbol} icin yeterli veri yok (Twelve Data status: ${candleRes.data.status || candleRes.data.code})`);
                        continue;
                    }

                    // Twelve Data en yeni mumu [0]'da verir, ters çeviriyoruz (eskiden yeniye)
                    const candles = candleRes.data.values.reverse();
                    const opens   = candles.map(c => parseFloat(c.open));
                    const highs   = candles.map(c => parseFloat(c.high));
                    const lows    = candles.map(c => parseFloat(c.low));
                    const closes  = candles.map(c => parseFloat(c.close));
                    // Twelve Data ücretsiz planda hacim bazen null - boş dizi ile güvenli al
                    const volumes = candles.map(c => parseFloat(c.volume || '0'));
                    const currentPrice = closes[closes.length - 1];

                    // ---- 2. KLASİK İNDİKATÖRLER ----
                    const rsiValues = RSI.calculate({ period: 14, values: closes });
                    const currentRSI = rsiValues[rsiValues.length - 1] || 50;

                    const macdValues = MACD.calculate({
                        fastPeriod: 12, slowPeriod: 26, signalPeriod: 9,
                        values: closes, SimpleMAOscillator: false, SimpleMASignal: false
                    });
                    const currentMACD = macdValues[macdValues.length - 1] || { histogram: 0, MACD: 0, signal: 0 };

                    const emaFast = EMA.calculate({ period: 21, values: closes });
                    const emaSlow = EMA.calculate({ period: 50, values: closes });
                    const currentEmaFast = emaFast[emaFast.length - 1] || 0;
                    const currentEmaSlow = emaSlow[emaSlow.length - 1] || 0;
                    const emaTrend = currentEmaFast > currentEmaSlow ? 'UPTREND' : 'DOWNTREND';

                    const atrValues = ATR.calculate({ period: 14, high: highs, low: lows, close: closes });
                    const currentATR = atrValues[atrValues.length - 1] || 0;

                    const bbValues = BollingerBands.calculate({ period: 20, stdDev: 2, values: closes });
                    const currentBB = bbValues[bbValues.length - 1] || { upper: 0, lower: 0, middle: 0 };
                    const bollingerPos = getBollingerPosition(currentPrice, currentBB.upper, currentBB.lower, currentBB.middle);

                    // Stochastic (Stoch RSI yerine klasik Stochastic kullanıyoruz - paket bunu destekliyor)
                    const stochValues = Stochastic.calculate({ high: highs, low: lows, close: closes, period: 14, signalPeriod: 3 });
                    const currentStoch = stochValues[stochValues.length - 1] || { k: 50, d: 50 };

                    // ---- 3. SMART MONEY / PRICE ACTION ----
                    const swingHigh = findSwingHigh(highs, 5);
                    const swingLow = findSwingLow(lows, 5);
                    const volumeSpike = detectVolumeSpike(volumes, 1.5);

                    // Bullish ve Bearish Order Block'ları ara
                    const bullishOB = findOrderBlock(opens, closes, highs, lows, 'bullish');
                    const bearishOB = findOrderBlock(opens, closes, highs, lows, 'bearish');
                    // Hangisi fiyata daha yakınsa onu kullan
                    let activeOB = null;
                    if (bullishOB && bearishOB) {
                        const distBull = Math.abs(currentPrice - bullishOB.price);
                        const distBear = Math.abs(currentPrice - bearishOB.price);
                        activeOB = distBull < distBear ? bullishOB : bearishOB;
                    } else {
                        activeOB = bullishOB || bearishOB;
                    }

                    // ---- 4. ALGO V3 SİNYAL ÜRETİMİ ----
                    const algoResult = generateAlgoSignal({
                        emaTrend,
                        rsi: currentRSI,
                        macdHist: currentMACD.histogram,
                        bollingerPos,
                        volumeSpike,
                        stochK: currentStoch.k,
                        stochD: currentStoch.d,
                        orderBlock: activeOB,
                        currentPrice,
                        swingHigh,
                        swingLow
                    });

                    // ---- 5. İNDİKATÖR AI'A YORUMLAT ----
                    const macdDirection = currentMACD.histogram > 0 ? 'Bullish' : 'Bearish';

                    const techPrompt = `Sen bir teknik analiz uzmanisın. Asagidaki Algo V3 benzeri Smart Money + Price Action verilerini analiz et ve SADECE JSON don.

Sembol: ${symbol}
Zaman Dilimi: 1 dakika
Mevcut Fiyat: ${currentPrice}

[Klasik Indikatorler]
RSI(14): ${currentRSI.toFixed(2)}
MACD Histogram: ${currentMACD.histogram.toFixed(6)} (${macdDirection})
EMA(21): ${currentEmaFast.toFixed(5)} | EMA(50): ${currentEmaSlow.toFixed(5)} | Trend: ${emaTrend}
ATR(14): ${currentATR.toFixed(5)}
Bollinger Pozisyonu: ${bollingerPos}
Stochastic K: ${currentStoch.k.toFixed(2)} | D: ${currentStoch.d.toFixed(2)}

[Smart Money / Price Action]
Swing High (Direnç): ${swingHigh || 'Bulunamadi'}
Swing Low (Destek): ${swingLow || 'Bulunamadi'}
Order Block: ${activeOB ? activeOB.type + ' @ ' + activeOB.price : 'Bulunamadi'}
Hacim Patlamasi: ${volumeSpike ? 'EVET' : 'HAYIR'}

[Algo V3 Sinyal Sistemi]
Sinyal: ${algoResult.signal} | Guc: ${algoResult.strength}/10
Bull Puani: ${algoResult.bullPoints.toFixed(1)} | Bear Puani: ${algoResult.bearPoints.toFixed(1)}

Sadece su JSON formatinda yanit ver (baska hic bir sey ekleme):
{ "sentiment": "Bullish" veya "Bearish" veya "Neutral", "reason": "Kisa ve net bir aciklama" }`;

                    let aiSentiment = 'Neutral';
                    let aiReason = '';

                    try {
                        const aiRes = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
                            model: indicatorModel,
                            messages: [{ role: "user", content: techPrompt }]
                        }, {
                            headers: {
                                'Authorization': `Bearer ${openRouterKey}`,
                                'HTTP-Referer': 'http://localhost',
                                'X-Title': 'AlgoV3'
                            }
                        });
                        const raw = aiRes.data.choices[0].message.content.replace(/```json|```/g, '').trim();
                        const parsed = JSON.parse(raw);
                        aiSentiment = parsed.sentiment || 'Neutral';
                        aiReason = parsed.reason || '';
                    } catch (aiErr) {
                        aiReason = 'AI yanit veremedi: ' + aiErr.message;
                    }

                    // ---- 6. VERİTABANINA KAYDET ----
                    await logsService.createOne({
                        symbol: symbol,
                        timeframe: '1m',
                        rsi_value: parseFloat(currentRSI.toFixed(2)),
                        macd_histogram: parseFloat(currentMACD.histogram.toFixed(6)),
                        macd_signal: macdDirection,
                        ema_trend: emaTrend,
                        ema_fast: parseFloat(currentEmaFast.toFixed(5)),
                        ema_slow: parseFloat(currentEmaSlow.toFixed(5)),
                        atr_value: parseFloat(currentATR.toFixed(5)),
                        bollinger_position: bollingerPos,
                        volume_spike: volumeSpike,
                        swing_high: swingHigh,
                        swing_low: swingLow,
                        order_block_type: activeOB ? activeOB.type : null,
                        order_block_price: activeOB ? activeOB.price : null,
                        stoch_rsi_k: parseFloat(currentStoch.k.toFixed(2)),
                        stoch_rsi_d: parseFloat(currentStoch.d.toFixed(2)),
                        algo_signal: algoResult.signal,
                        algo_strength: algoResult.strength,
                        ai_sentiment: aiSentiment,
                        ai_reason: aiReason
                    });

                    logger.info(`[Algo V3] ${symbol} | Sinyal: ${algoResult.signal} (${algoResult.strength}/10) | AI: ${aiSentiment} | OB: ${activeOB?.type || '-'}`);

                } catch (symErr) {
                    logger.error(`[Algo V3] ${symbol} hata: ${symErr.message}`);
                }
            }
    });
};

import axios from 'axios';

// ============================================================
//  MASTER AI ENGINE - Nihai Karar Verici (Patron Beyin)
//  indicator_logs + news tablolarından verileri toplar,
//  Confluence (Kesişim) analizi yapar ve trades tablosuna 
//  AL/SAT emri girer.
// ============================================================

export default ({ schedule }, { env, services, logger, database, getSchema }) => {
    const { ItemsService } = services;

    // Her 1 dakikada bir çalışır (Directus schedule cron — setInterval kullanılmıyor)
    schedule('*/1 * * * *', async () => {
        logger.info('[Master AI] Beyin motoru tetiklendi, confluence analizi basliyor...');
        const openRouterKey = env.OPENROUTER_API_KEY;
        if (!openRouterKey) {
            logger.warn('[Master AI] OPENROUTER_API_KEY eksik!');
            return;
        }

            const currentSchema = await getSchema({ database });
            const currentDb = database;

            try {
                const settingsService = new ItemsService('general_settings', { schema: currentSchema, knex: currentDb });
                const logsService = new ItemsService('indicator_logs', { schema: currentSchema, knex: currentDb });
                const newsService = new ItemsService('news', { schema: currentSchema, knex: currentDb });
                const tradesService = new ItemsService('trades', { schema: currentSchema, knex: currentDb });

                let settings;
                try { settings = (await settingsService.readByQuery({ limit: 1 }))[0]; } catch(e) { return; }
                if (!settings) return;

                const masterModel = settings.master_ai_model || 'anthropic/claude-3.5-sonnet';

                // Takip ettiğimiz semboller
                const symbols = ['OANDA:EUR_USD', 'OANDA:GBP_USD', 'OANDA:XAU_USD', 'OANDA:WTICO_USD', 'OANDA:NAS100_USD'];

                for (const symbol of symbols) {
                    try {
                        // ---- 1. SON TEKNİK ANALİZ LOGLARINI ÇEK (Son 5 dakika) ----
                        const recentLogs = await logsService.readByQuery({
                            filter: { symbol: { _eq: symbol } },
                            sort: ['-date_created'],
                            limit: 5
                        });

                        if (!recentLogs || recentLogs.length === 0) continue; // Henüz veri yoksa atla

                        const latestLog = recentLogs[0];

                        // ---- 2. CONFLUENCE (KESİŞİM) KONTROLÜ ----
                        // Master AI'ı her dakika çağırmak pahalıdır.
                        // Sadece güçlü sinyal olduğunda veya güçlü haber olduğunda devreye girer.

                        const algoSignal = latestLog.algo_signal;
                        const algoStrength = latestLog.algo_strength || 0;
                        const aiSentiment = latestLog.ai_sentiment;

                        // Son 2 saatteki yüksek etkili haberleri çek
                        const recentNews = await newsService.readByQuery({
                            filter: {
                                is_evaluated: { _eq: true },
                                importance: { _gte: 2 } // Orta ve üzeri önemli haberler
                            },
                            sort: ['-news_datetime'],
                            limit: 5
                        });

                        const hasStrongNews = recentNews.some(n => n.importance >= 3 || Math.abs(n.impact_score) >= 60);
                        const isStrongSignal = algoStrength >= 5; // Algo V3 gücü 5+ ise güçlü sinyal

                        // Confluence mantığı: Sinyal güçlü VEYA haber çok güçlü olmalı
                        if (!isStrongSignal && !hasStrongNews) {
                            continue; // İkisi de zayıfsa Master AI'ı rahatsız etme
                        }

                        // Bu sembolde zaten açık işlem var mı kontrol et
                        const openTrades = await tradesService.readByQuery({
                            filter: { status: { _eq: 'OPEN' }, symbol: { _eq: symbol } }
                        });
                        if (openTrades.length > 0) continue; // Zaten açık işlem var, atla

                        // ---- 3. VERİLERİ MASTER AI'A GÖNDERİLECEK ŞEKİLDE PAKETLE ----
                        
                        // Son 5 dakikanın teknik özeti
                        const techSummary = recentLogs.map((log, i) => {
                            return `[${i + 1} dk once] RSI:${log.rsi_value} | MACD:${log.macd_signal} | Trend:${log.ema_trend} | Algo:${log.algo_signal}(${log.algo_strength}/10) | OB:${log.order_block_type || '-'} | Vol Spike:${log.volume_spike ? 'EVET' : 'HAYIR'} | AI:${log.ai_sentiment}`;
                        }).join("\n");

                        // Haberlerin özeti
                        let newsSummary = "Piyasayi etkileyen onemli haber yok.";
                        if (recentNews.length > 0) {
                            newsSummary = recentNews.map(n => {
                                return `[Onem:${n.importance}] ${n.headline} | Etki:${n.impact_score} | Yon:${n.sentiment} | Etkilenen: ${JSON.stringify(n.affected_assets)}`;
                            }).join("\n");
                        }

                        logger.info(`[Master AI] ${symbol} icin Confluence tespit edildi. Karar soruluyor (${masterModel})...`);

                        // ---- 4. MASTER AI'A SOR ----
                        const masterPrompt = `Sen dunyanin en iyi hedge fund yoneticisisin. Asagidaki kapsamli piyasa verilerini incele ve islem karari ver.

KURALLAR:
1. Eger son dakika cok guclu/yikici bir haber varsa (Savas, Baris, Faiz karari, CPI surpizi vs), teknik sinyalleri tamamen ezip gecebilirsin ve direkt habere gore islem acabilirsin.
2. Eger haber yoksa veya etkisi dusukse, teknik analiz verilerine (ozellikle Algo V3 sinyali ve Order Block) gore karar ver.
3. Eger sinyaller karisiksa (teknik al diyor ama haber satisa isaret ediyorsa), WAIT (bekle) kararini ver.
4. Risk yonetimi onemli: Guven puanin 60'in altindaysa islem acma.

SEMBOL: ${symbol}

[SON 5 DAKIKANIN TEKNİK ANALİZİ (Algo V3)]
${techSummary}

[SON ÖNEMLİ HABERLER]
${newsSummary}

Asagidaki JSON formatinda SADECE gecerli bir JSON objesi don (baska hicbir sey ekleme):
{
  "decision": "LONG", "SHORT" veya "WAIT",
  "confidence": 1-100 arasi guven puani,
  "stop_loss_percent": onerilen zarar kes yuzde orani (ornegin 0.3),
  "take_profit_percent": onerilen kar al yuzde orani (ornegin 0.6),
  "entry_reason": "Teknik ve temel verileri nasil harmanladigini detayli aciklayan metin."
}`;

                        const masterRes = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
                            model: masterModel,
                            messages: [{ role: "user", content: masterPrompt }]
                        }, {
                            headers: {
                                'Authorization': `Bearer ${openRouterKey}`,
                                'HTTP-Referer': 'http://localhost',
                                'X-Title': 'MasterAI'
                            }
                        });

                        const masterRaw = masterRes.data.choices[0].message.content.replace(/```json|```/g, '').trim();
                        const decision = JSON.parse(masterRaw);

                        logger.info(`[Master AI] ${symbol} Karar: ${decision.decision} | Guven: ${decision.confidence}%`);

                        // ---- 5. İŞLEM AÇMA ----
                        if ((decision.decision === 'LONG' || decision.decision === 'SHORT') && decision.confidence >= 60) {
                            
                            const entryPrice = latestLog.ema_fast || 0; // Son bilinen fiyat (EMA yaklaşık)
                            
                            // Master AI'ın önerdiği SL/TP oranlarını kullan
                            const slPercent = decision.stop_loss_percent || 0.3;
                            const tpPercent = decision.take_profit_percent || 0.6;
                            
                            const slOffset = entryPrice * (slPercent / 100);
                            const tpOffset = entryPrice * (tpPercent / 100);

                            const stopLoss = decision.decision === 'LONG' ? entryPrice - slOffset : entryPrice + slOffset;
                            const takeProfit = decision.decision === 'LONG' ? entryPrice + tpOffset : entryPrice - tpOffset;

                            await tradesService.createOne({
                                symbol: symbol,
                                direction: decision.decision,
                                entry_price: entryPrice,
                                current_price: entryPrice,
                                stop_loss: stopLoss,
                                take_profit: takeProfit,
                                status: 'OPEN',
                                pnl_percentage: 0,
                                master_ai_reason: `[Guven: ${decision.confidence}%] ${decision.entry_reason}`
                            });

                            logger.info(`[ISLEM ACILDI] ${decision.decision} ${symbol} @ ${entryPrice} | SL: ${stopLoss.toFixed(5)} | TP: ${takeProfit.toFixed(5)}`);
                        }

                    } catch (symErr) {
                        logger.error(`[Master AI] ${symbol} hata: ${symErr.message}`);
                    }
                }

        } catch (err) {
            logger.error('[Master AI Engine] Genel Hata: ' + err.message);
        }
    });
};

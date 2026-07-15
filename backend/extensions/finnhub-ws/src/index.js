import { WebSocket } from 'ws';

export default ({ action }, { env, services, logger, database, getSchema }) => {
    const { ItemsService } = services;

    action('server.start', async () => {
        const apiKey = env.FINNHUB_API_KEY;
        if (!apiKey) {
            logger.warn('FINNHUB_API_KEY bulunamadı. Haber WebSocket sunucusu başlatılmadı.');
            return;
        }

        logger.info('Finnhub WebSocket sunucusuna bağlanılıyor...');
        const ws = new WebSocket(`wss://ws.finnhub.io?token=${apiKey}`);

        ws.on('open', () => {
            logger.info('Finnhub WebSocket bağlantısı başarılı!');
            
            // Takip edilecek finansal enstrümanlar (Forex, Emtia, Endeks vb.)
            const symbols = [
                'OANDA:EUR_USD', 'OANDA:GBP_USD', 'OANDA:USD_JPY', 'OANDA:XAU_USD', // Altın
                'OANDA:WTICO_USD', // Ham Petrol (WTI)
                'OANDA:NAS100_USD' // Nasdaq (US100)
            ];

            // Tüm sembollere tek tek abone oluyoruz
            symbols.forEach(symbol => {
                ws.send(JSON.stringify({ 'type': 'subscribe', 'symbol': symbol }));
                logger.info(`Abone olundu: ${symbol}`);
            });
        });

        ws.on('message', async (data) => {
            try {
                const parsed = JSON.parse(data);
                if (parsed.type === 'ping') return;
                
                // Finnhub'dan gelen anlık (trade veya news) verisini yakalıyoruz.
                const currentSchema = await getSchema({ database });
                const currentDb = database;
                
                if (parsed.type === 'news') {
                    const itemData = parsed.data[0];
                    if (itemData && itemData.url) {
                        const newsService = new ItemsService('news', { schema: currentSchema, knex: currentDb });
                        try {
                            await newsService.createOne({
                                headline: itemData.headline,
                                summary: itemData.summary,
                                source: itemData.source || "Finnhub_WS",
                                url: itemData.url,
                                news_datetime: new Date().toISOString(),
                                is_evaluated: false,
                                importance: 0
                            });
                        } catch (dupErr) {
                            // Unique (url) kisiti ihlali: Ayni haber zaten mevcut, sessizce gec
                        }
                    }
                } 
                else if (parsed.type === 'trade') {
                    // Position Manager: Anlik fiyatlarla acik islemleri kontrol et
                    const itemData = parsed.data[0];
                    if (!itemData) return;
                    
                    const tickPrice = itemData.p;
                    const symbol = itemData.s; // Ornek: OANDA:EUR_USD

                    const tradesService = new ItemsService('trades', { schema: currentSchema, knex: currentDb });
                    const openTrades = await tradesService.readByQuery({
                        filter: { status: { _eq: 'OPEN' }, symbol: { _eq: symbol } }
                    });

                    if (openTrades.length > 0) {
                        const settingsService = new ItemsService('general_settings', { schema: currentSchema, knex: currentDb });
                        let settings;
                        try { settings = (await settingsService.readByQuery({ limit: 1 }))[0]; } catch(e) {}
                        
                        const trailingMode = settings?.trailing_stop_mode || "AUTO";
                        const trailingPercent = settings?.trailing_stop_percentage || 0.5; // yuzde olarak

                        for (const trade of openTrades) {
                            let newStatus = 'OPEN';
                            let closePrice = null;

                            // 1. PnL Hesapla (Yuzdelik)
                            const pnlPercentage = trade.direction === 'LONG' 
                                ? ((tickPrice - trade.entry_price) / trade.entry_price) * 100 
                                : ((trade.entry_price - tickPrice) / trade.entry_price) * 100;

                            let newStopLoss = trade.stop_loss;

                            // 2. Trailing Stop Mantigi (Iz Suren Stop)
                            if (pnlPercentage >= trailingPercent) {
                                if (trailingMode === 'AUTO') {
                                    // Fiyat firladiysa, Stop seviyesini fiyatin yari kari noktasina tasi
                                    const lockedProfitPrice = trade.direction === 'LONG' 
                                        ? trade.entry_price + (trade.entry_price * (pnlPercentage * 0.5) / 100)
                                        : trade.entry_price - (trade.entry_price * (pnlPercentage * 0.5) / 100);
                                    
                                    if (trade.direction === 'LONG' && lockedProfitPrice > trade.stop_loss) newStopLoss = lockedProfitPrice;
                                    if (trade.direction === 'SHORT' && lockedProfitPrice < trade.stop_loss) newStopLoss = lockedProfitPrice;
                                } else {
                                    // FIXED: Kara gectiyse stop'u basabasa veya az kara cek
                                    const bePrice = trade.direction === 'LONG' 
                                        ? trade.entry_price * 1.001 
                                        : trade.entry_price * 0.999;
                                    if (trade.direction === 'LONG' && bePrice > trade.stop_loss) newStopLoss = bePrice;
                                    if (trade.direction === 'SHORT' && bePrice < trade.stop_loss) newStopLoss = bePrice;
                                }
                            }

                            // 3. Stop-Loss veya Take-Profit'e Degme Kontrolu
                            if (trade.direction === 'LONG') {
                                if (tickPrice <= newStopLoss) {
                                    newStatus = pnlPercentage > 0 ? 'CLOSED_PROFIT' : 'CLOSED_LOSS';
                                    closePrice = tickPrice;
                                } else if (tickPrice >= trade.take_profit) {
                                    newStatus = 'CLOSED_PROFIT';
                                    closePrice = tickPrice;
                                }
                            } else {
                                if (tickPrice >= newStopLoss) {
                                    newStatus = pnlPercentage > 0 ? 'CLOSED_PROFIT' : 'CLOSED_LOSS';
                                    closePrice = tickPrice;
                                } else if (tickPrice <= trade.take_profit) {
                                    newStatus = 'CLOSED_PROFIT';
                                    closePrice = tickPrice;
                                }
                            }

                            // 4. Veritabanini Guncelle
                            await tradesService.updateOne(trade.id, {
                                current_price: tickPrice,
                                pnl_percentage: pnlPercentage,
                                stop_loss: newStopLoss,
                                status: newStatus,
                                close_price: closePrice
                            });

                            if (newStatus !== 'OPEN') {
                                logger.info(`[ISLEM KAPANDI] ${trade.symbol} | Yon: ${trade.direction} | Kapanis: ${closePrice} | PnL: %${pnlPercentage.toFixed(2)}`);
                            }
                        }
                    }
                }
            } catch (err) {
                logger.error(`WebSocket Mesaj Hatası: ${err.message}`);
            }
        });

        ws.on('close', () => {
            logger.warn('Finnhub WebSocket bağlantısı koptu!');
        });
        
        ws.on('error', (err) => {
            logger.error(`Finnhub WebSocket Hatası: ${err.message}`);
        });
    });
};

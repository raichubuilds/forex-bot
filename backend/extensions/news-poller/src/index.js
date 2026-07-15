import axios from 'axios';

// ============================================================
//  NEWS POLLER - Finnhub REST API Haber Çekici
//  Her 1 dakikada bir Finnhub'dan genel ve forex haberlerini
//  çeker. URL unique kısıtı sayesinde duplicate kaydedilmez.
// ============================================================

export default ({ schedule }, { env, services, logger, database, getSchema }) => {
    const { ItemsService } = services;

    // Her 1 dakikada bir çalışır
    schedule('*/1 * * * *', async () => {
        logger.info('[News Poller] Tetikleyici calisti, haberler kontrol ediliyor...');
        const finnhubKey = env.FINNHUB_API_KEY;
        if (!finnhubKey) {
            logger.warn('[News Poller] FINNHUB_API_KEY bulunamadi!');
            return;
        }

        const currentSchema = await getSchema({ database });
        const currentDb = database;
        const newsService = new ItemsService('news', { schema: currentSchema, knex: currentDb });

        // Finnhub ücretsiz planda erişilebilen haber kategorileri
        const categories = ['general', 'forex', 'merger'];
        let totalSaved = 0;

        for (const category of categories) {
            try {
                const res = await axios.get(
                    `https://finnhub.io/api/v1/news?category=${category}&token=${finnhubKey}`
                );

                if (!res.data || !Array.isArray(res.data)) continue;

                // En fazla son 20 haberi işle (rate limit ve performans için)
                const newsItems = res.data.slice(0, 20);

                for (const item of newsItems) {
                    if (!item.url || !item.headline) continue;

                    try {
                        await newsService.createOne({
                            headline: item.headline,
                            summary: item.summary || '',
                            source: item.source || `finnhub_${category}`,
                            url: item.url,
                            // Finnhub datetime Unix timestamp olarak geliyor
                            news_datetime: item.datetime
                                ? new Date(item.datetime * 1000).toISOString()
                                : new Date().toISOString(),
                            is_evaluated: false,
                            importance: 0
                        });
                        totalSaved++;
                    } catch (dupErr) {
                        // Unique URL kısıtı - zaten mevcut haber, sessizce geç
                    }
                }
            } catch (catErr) {
                logger.error(`[News Poller] ${category} kategorisi hatasi: ${catErr.message}`);
            }
        }

        if (totalSaved > 0) {
            logger.info(`[News Poller] ${totalSaved} yeni haber kaydedildi.`);
        }
    });
};

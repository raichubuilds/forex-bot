import axios from 'axios';

export default ({ action }, { env, services, logger, database, getSchema }) => {
    const { ItemsService } = services;

    // Sadece news tablosuna yeni bir kayıt eklendiğinde tetiklenir
    action('news.items.create', async (meta, context) => {
        let itemIds = [];
        if (meta.key) itemIds.push(meta.key);
        if (meta.keys) itemIds = meta.keys;

        if (itemIds.length === 0) return;

        const openRouterKey = env.OPENROUTER_API_KEY;
        if (!openRouterKey) {
            logger.warn('OPENROUTER_API_KEY eksik, haber değerlendirilemiyor.');
            return;
        }

        // Action hook context'i içinden mevcut şemayı ve db bağlantısını alarak service başlatıyoruz
        const currentSchema = context.schema || schema;
        const currentDb = context.database || database;
        const newsService = new ItemsService('news', { schema: currentSchema, knex: currentDb });
        const settingsService = new ItemsService('general_settings', { schema: currentSchema, knex: currentDb });

        let settings = {};
        try {
            settings = (await settingsService.readByQuery({ limit: 1 }))[0];
        } catch (err) {
            logger.warn("general_settings okunamadı, varsayılan modeller kullanılacak.");
        }
        
        // Arayüzden girilen model yoksa varsayılan olarak gpt-4o-mini kullan
        const aiModel = settings.news_ai_model || "openai/gpt-4o-mini";

        for (const itemId of itemIds) {
            try {
                // Haberin tam içeriğini veritabanından çekiyoruz
                const item = await newsService.readOne(itemId);
                
                // Daha önce değerlendirildiyse (veya veri yoksa) pas geçiyoruz
                if (!item || item.is_evaluated) continue;
                
                const headline = item.headline || "";
                const summary = item.summary || "";

                if (!headline && !summary) {
                    logger.warn(`Haber içeriği boş olduğu için analiz edilmedi (ID: ${itemId})`);
                    continue;
                }

                logger.info(`Haber (ID: ${itemId}) OpenRouter (${aiModel}) modeline gönderiliyor...`);

                const prompt = `Lütfen aşağıdaki finansal haberi analiz et ve sadece JSON formatında yanıt dön. Başka hiçbir açıklama, yorum veya markdown karakteri (örneğin \`\`\`json) ekleme. Sadece geçerli bir JSON objesi döndür.

Haber Başlığı: ${headline}
Özet: ${summary}

Dönmen gereken JSON yapısı tam olarak şöyle olmalıdır:
{
  "importance": <1 düşük, 2 orta, 3 yüksek>,
  "impact_score": <-100 ile 100 arası tamsayı (eksi değerler düşüş, artı değerler yükseliş)>,
  "sentiment": <"Bullish", "Bearish" veya "Neutral">,
  "affected_assets": <örneğin ["EUR_USD", "XAU_USD"] gibi etkilenen paritelerin listesi>
}`;

                const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
                    model: aiModel,
                    messages: [{ role: "user", content: prompt }]
                }, {
                    headers: {
                        'Authorization': `Bearer ${openRouterKey}`,
                        'HTTP-Referer': 'http://localhost:8055',
                        'X-Title': 'Forex Bot'
                    }
                });

                const content = response.data.choices[0].message.content;
                
                // LLM fazladan markdown karakterleri eklerse onları temizliyoruz
                const jsonString = content.replace(/```json|```/g, '').trim();
                const result = JSON.parse(jsonString);

                // OpenRouter'dan dönen analiz sonucuyla veritabanını güncelliyoruz
                await newsService.updateOne(itemId, {
                    importance: result.importance,
                    impact_score: result.impact_score,
                    sentiment: result.sentiment,
                    affected_assets: result.affected_assets,
                    is_evaluated: true
                });

                logger.info(`Haber Başarıyla Değerlendirildi (ID: ${itemId}) | Yön: ${result.sentiment} | Skor: ${result.impact_score}`);

            } catch (error) {
                logger.error(`AI Analiz Hatası (ID: ${itemId}): ${error.message}`);
            }
        }
    });
};

/**
 * Netlify Function: analyze.js
 * Recebe a imagem em base64 do frontend (WAiNK), consulta a API do Gemini
 * usando a variável de ambiente GEMINI_API_KEY (segura no servidor) e retorna
 * o JSON com identificação, preço médio de mercado e ficha técnica.
 */
exports.handler = async (event) => {
    const headers = {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS'
    };

    // Suporte a preflight CORS
    if (event.httpMethod === 'OPTIONS') {
        return { statusCode: 204, headers, body: '' };
    }

    if (event.httpMethod !== 'POST') {
        return {
            statusCode: 405,
            headers,
            body: JSON.stringify({ error: 'Método não permitido. Use POST.' })
        };
        // Descobre automaticamente o modelo Flash ativo na sua chave (evita erro 404)
        let modelName = 'gemini-1.5-flash';
        try {
            const listRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
            if (listRes.ok) {
                const listData = await listRes.json();
                const available = (listData.models || [])
                    .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
                    .map(m => m.name.replace(/^models\//, ''));

                const preferred = available.find(n => n.includes('2.5-flash') && !n.includes('lite'))
                    || available.find(n => n.includes('2.0-flash') && !n.includes('lite'))
                    || available.find(n => n.includes('1.5-flash'))
                    || available.find(n => n.includes('flash'))
                    || available[0];

                if (preferred) modelName = preferred;
            }
        } catch (_) {
            // Se falhar ao listar, segue com o padrão acima
        }

        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;

        const prompt = `Você é o sistema de visão computacional do app WAiNK. Analise a foto com atenção (mesmo em ângulo parcial, traseira, lateral, de longe, à noite ou com reflexo) e identifique o veículo real: marca, modelo exato/versão mais provável, ano estimado e categoria. Se houver um carro na foto, SEMPRE forneça o seu melhor palpite baseado em faróis, lanternas, grade, rodas, silhueta ou emblemas. Só retorne brand="Não identificado" se claramente NÃO houver nenhum veículo/carro na imagem. Retorne preço médio de mercado no Brasil em Reais (números inteiros) e ficha técnica realista em português.`;

        const payload = {
            contents: [
                {
                    role: 'user',
                    parts: [
                        { text: prompt },
                        {
                            inlineData: {
                                mimeType,
                                data: base64Image
                            }
                        }
                    ]
                }
            ],
            generationConfig: {
                temperature: 0.2,
                responseMimeType: 'application/json',
                responseSchema: {
                    type: 'OBJECT',
                    properties: {
                        brand: { type: 'STRING' },
                        model: { type: 'STRING' },
                        year: { type: 'INTEGER' },
                        category: { type: 'STRING' },
                        plate: { type: 'STRING' },
                        priceAvg: { type: 'INTEGER' },
                        priceMin: { type: 'INTEGER' },
                        priceMax: { type: 'INTEGER' },
                        priceTrend: { type: 'STRING' },
                        specs: {
                            type: 'OBJECT',
                            properties: {
                                engine: { type: 'STRING' },
                                power: { type: 'STRING' },
                                torque: { type: 'STRING' },
                                transmission: { type: 'STRING' },
                                acceleration: { type: 'STRING' },
                                topSpeed: { type: 'STRING' },
                                fuel: { type: 'STRING' },
                                weight: { type: 'STRING' }
                            },
                            required: ['engine', 'power', 'torque', 'transmission', 'acceleration', 'topSpeed', 'fuel', 'weight']
                        }
                    },
                    required: ['brand', 'model', 'year', 'category', 'plate', 'priceAvg', 'priceMin', 'priceMax', 'priceTrend', 'specs']
                }
            }
        };

        const response = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            const errText = await response.text();
            return {
                statusCode: response.status,
                headers,
                body: JSON.stringify({ error: `Erro na API do Gemini: ${response.status}`, details: errText })
            };
        }

        const result = await response.json();
        const text = result?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) {
            return {
                statusCode: 502,
                headers,
                body: JSON.stringify({ error: 'Resposta vazia da IA.' })
            };
        }

        return {
            statusCode: 200,
            headers,
            body: text
        };
    } catch (err) {
        return {
            statusCode: 500,
            headers,
            body: JSON.stringify({ error: 'Erro interno ao processar a imagem.', details: err.message })
        };
    }
};

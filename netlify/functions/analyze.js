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
    }

    try {
        const apiKey = process.env.GEMINI_API_KEY;
        const { mimeType, base64Image, query } = JSON.parse(event.body || '{}');
        const isTextLookup = typeof query === 'string' && query.trim().length > 0;

        if (!isTextLookup && (!mimeType || !base64Image)) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ error: 'Imagem ou nome do veículo ausente.' })
            };
        }

        // Lista de modelos em ordem de prioridade (fallback automático em caso de erro 429)
        const models = [
            'gemini-3.1-flash-lite',
            'gemini-3.5-flash-lite',
            'gemini-2.5-flash-lite'
        ];

        const prompt = isTextLookup
            ? `Você é o sistema automotivo do app WAiNK. Retorne a ficha técnica realista em português e o preço médio de mercado no Brasil (em Reais, números inteiros) para o seguinte veículo (carro ou moto): "${query.trim()}". Use exatamente a marca, modelo e ano informados.`
            : `Você é o sistema de visão computacional do app WAiNK. Identifique o veículo real na foto (carro ou moto: marca, modelo exato/versão, ano estimado, categoria). Se não houver um veículo (carro ou moto) na foto ou não for possível identificar, retorne brand="Não identificado". Retorne preço médio de mercado no Brasil em Reais (números inteiros) e ficha técnica realista em português.`;

        const parts = isTextLookup
            ? [{ text: prompt }]
            : [
                { text: prompt },
                {
                    inlineData: {
                        mimeType,
                        data: base64Image
                    }
                }
            ];

        const payload = {
            contents: [
                {
                    role: 'user',
                    parts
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

        let response = null;
        let lastErrText = '';

        // Tenta cada modelo da lista se o anterior retornar 429 (limite atingido)
        for (const model of models) {
            const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
            response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (response.status !== 429) {
                break; // Sucesso ou outro erro diferente de limite
            }

            lastErrText = await response.text();
        }

        if (!response.ok) {
            const errText = lastErrText || await response.text();
            if (response.status === 429) {
                return {
                    statusCode: 429,
                    headers,
                    body: JSON.stringify({ error: 'Limite da API atingido em todos os modelos (429). Aguarde 1 minuto.', details: errText })
                };
            }
            return {
                statusCode: response.status,
                headers,
                body: JSON.stringify({ error: `Erro na API do Gemini: ${response.status}`, details: errText })
            };
        }

        const result = await response.json();
        const text = result?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) {
            const finishReason = result?.candidates?.[0]?.finishReason || result?.promptFeedback?.blockReason || 'DESCONHECIDO';
            return {
                statusCode: 502,
                headers,
                body: JSON.stringify({ error: `Resposta vazia da IA (${finishReason}).` })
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

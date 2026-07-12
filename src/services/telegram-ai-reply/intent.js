const { normalizeQueryText } = require("./text-utils");

function isGreetingQuery(text) {
  const normalizedText = normalizeQueryText(text);
  const greetings = [
    "привет",
    "здравствуйте",
    "здравствуй",
    "добрый день",
    "доброе утро",
    "добрый вечер",
    "салам",
    "hello",
    "hi",
    "hey",
  ];

  return greetings.some(
    (greeting) =>
      normalizedText === greeting ||
      normalizedText.startsWith(`${greeting} `) ||
      normalizedText.startsWith(`${greeting}!`) ||
      normalizedText.startsWith(`${greeting},`) ||
      normalizedText.startsWith(`${greeting}.`),
  );
}

function isCapabilityQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return (
    /(что|че|чем)\s+(ты\s+)?(умеешь|можешь)/.test(normalizedText) ||
    /(what can you do|what do you do|your capabilities)/.test(normalizedText)
  );
}

function isRecommendationQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(посовет|порекоменду|подбери|подобрать|выбрать|лучше купить|что взять|какой .*лучше|какую .*лучше|какие .*лучше|recommend|suggest|which .*buy|what should i buy)/.test(
    normalizedText,
  );
}

function isProductQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(товар|продукт|ассортимент|каталог|позици|наличи|цена|стоимост|артикул|бренд|остат|склад|статус|подробнее|детал|price|product|catalog|stock|sku|brand|status|details)/.test(
    normalizedText,
  );
}

function isAvailabilityQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(у тебя есть|есть ли|есть\??|в наличии|наличи|остат|найди|покажи|ищу|подбери|available|in stock|do you have|have any|find|show)/.test(
    normalizedText,
  );
}

function isProductListQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(какие\s+(товар|продукт|позици)|что\s+(есть|в наличии)|ассортимент|каталог|список\s+(товар|продукт|позици)|list\s+(products|items)|catalog)/.test(
    normalizedText,
  );
}

function isPriceQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(цена|стоимост|сколько стоит|price|cost)/.test(normalizedText);
}

function isDetailedProductQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(подробнее|детал|характерист|полност|вся инф|все данные|more info|details|full info)/.test(
    normalizedText,
  );
}

function isStockCountQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(остат|сколько.*(есть|остал|на складе)|колич|qty|stock count|how many)/.test(
    normalizedText,
  );
}

function isStatusQuery(text) {
  return /(статус|status)/.test(normalizeQueryText(text));
}

function isSkuQuery(text) {
  return /(артикул|код|sku|product id|id товара)/.test(normalizeQueryText(text));
}

function isBrandQuery(text) {
  return /(бренд|производител|brand|maker|manufacturer)/.test(
    normalizeQueryText(text),
  );
}

function isCategoryQuery(text) {
  return /(категор|раздел|тип|category|section)/.test(normalizeQueryText(text));
}

function isThanksQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /^(спасибо|благодарю|рахмет|thanks|thank you|thx)\b/.test(
    normalizedText,
  );
}

function isFarewellQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /^(пока|до свидания|увидимся|bye|goodbye|see you)\b/.test(
    normalizedText,
  );
}

module.exports = {
  isAvailabilityQuery,
  isBrandQuery,
  isCapabilityQuery,
  isCategoryQuery,
  isDetailedProductQuery,
  isFarewellQuery,
  isGreetingQuery,
  isPriceQuery,
  isProductListQuery,
  isProductQuery,
  isRecommendationQuery,
  isSkuQuery,
  isStatusQuery,
  isStockCountQuery,
  isThanksQuery,
};

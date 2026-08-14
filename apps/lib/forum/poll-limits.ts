/**
 * Ограничения опроса — без серверных зависимостей: их знает и форма в браузере,
 * и проверка на сервере. Отдельный модуль нужен потому, что импорт значения из
 * lib/forum/polls утащил бы в браузерный бандл весь слой доступа к БД.
 */
export const MAX_POLL_OPTIONS = 20;
export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_QUESTION = 300;
export const MAX_POLL_OPTION_LENGTH = 100;

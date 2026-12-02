# Инструкции для работы с проектом

## Окружение

- Основная ОС: Windows 11.
- Команды на компьютере выполняются в PowerShell.
- Локальное окружение разработки запускается через Docker Desktop
  в режиме Linux-контейнеров с Docker Compose.
- Используется compose.dev.yaml и образ node:24.22.1.
- Внутри образа проверены Node.js 24.22.1, Yarn 1.22.22 и GNU Make.
- Не требуй установки Node.js, Yarn и Make на компьютере:
  команды проекта выполняются внутри контейнера.
- Не смешивай Windows-зависимости с Linux-зависимостями.
  node_modules хранится в отдельном Docker-томе.

## Установка и запуск

Все команды ниже выполняются из корня репозитория.

Проверка конфигурации:

    docker compose -f compose.dev.yaml config --quiet

Установка зависимостей:

    docker compose -f compose.dev.yaml run --rm dev yarn install --frozen-lockfile

Запуск окружения разработки:

    docker compose -f compose.dev.yaml up

Остановка при запуске в текущем терминале: Ctrl+C.

Установка зависимостей и запуск окружения успешно выполнены пользователем.
Это не подтверждает прохождение тестов или работоспособность всех страниц.

Сервисы:

- приложение: http://localhost:3000
- Webpack dev server: http://localhost:5050
- mock API: http://localhost:8080

Особенности:

- Внешние порты опубликованы только на 127.0.0.1.
- HOST=0.0.0.0 используется для прослушивания внутри контейнера.
- DEV_HOST=localhost используется в адресах ресурсов для браузера.
- DEV_BIND_HOST=0.0.0.0 задаёт адрес прослушивания Webpack.
- Изменения исходников в контейнере видны в рабочей папке компьютера.
- Mock API запускается без наблюдения за исходниками. После изменений
  src/testing-server.js или его модулей нужен перезапуск окружения;
  не выполняй его без согласования и не запускай второй экземпляр на тех же портах.
- Если порт занят, сначала выясни владельца. Не останавливай
  посторонние службы и контейнеры без согласования.
- При смене внешнего порта API проверь также адрес API для браузера.
- Не используй docker compose down -v без согласования:
  команда удаляет тома проекта, включая установленные зависимости.

## Сборка

В проекте объявлена команда make build. Запуск через Docker:

    docker compose -f compose.dev.yaml run --rm dev make build

2026-12-02 сборка проверена: Webpack, генерация service worker и Babel завершились
с кодом 0; Babel обработал 251 файл. Дополнительно node --check прошёл для
собранных dist/containers/Search.js и dist/redux/create-store.js.
Webpack сообщает предупреждения размера ресурсов и entrypoint main (8,43 MiB),
Browserslist — об устаревшей базе. Зависимости не обновлялись.
Не запускай сборку одновременно с dev-серверами: они используют общие
генерируемые файлы. С отдельного разрешения пользователя выполнена цепочка:

    docker compose -f compose.dev.yaml stop dev
    docker compose -f compose.dev.yaml run --rm --no-deps dev make build
    docker compose -f compose.dev.yaml up -d dev

Dev-окружение после сборки восстановлено и повторно проверено браузерным smoke.
Запуск production-сервера с реальным API и deployment не выполнялись.
Перезапуск dev заново генерирует dev-артефакты; он не сохраняет production dist.

Существующие Dockerfile предназначены для упаковки готовых артефактов.
Не считай их самостоятельной сборкой проекта из исходников.

## Тестирование

### Проверенные unit-тесты

Запуск из корня репозитория через PowerShell:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/utils/jai-popup.test.js

Команда успешно выполнена пользователем: 13 тестов прошли.

Проверяются выбор материалов для popup, задержка показа,
глубина прокрутки, сброс таймера при активности, видимость
вкладки и очистка обработчиков.

Браузер и запущенные серверы для этих тестов не нужны.
Команду можно выполнять параллельно с окружением разработки.

### Unit-тесты параметров поиска

Запуск из корня репозитория через PowerShell:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/utils/search-query.test.js src/utils/jai-popup.test.js

Команда проверена: 53 теста прошли, 0 упало
(40 тестов параметров поиска и 13 регрессионных тестов popup).

Проверяются нормализация и сериализация query parameters, фильтры,
даты, сортировка, пагинация, Unicode, ключи кэша и сброс страницы
при изменении критериев. Браузер и запущенные серверы не нужны.
Это не проверка поискового API или интерфейса поиска.

Проверка новых файлов без автоматического исправления:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn eslint src/constants/search.js src/utils/search-query.js src/utils/search-query.test.js
    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn prettier --check src/constants/search.js src/utils/search-query.js src/utils/search-query.test.js

### Unit-тесты локальной логики поиска

Запуск вместе с проверками предыдущего этапа и регрессией popup:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/utils/search-content.test.js src/utils/local-search.test.js src/utils/search-query.test.js src/utils/jai-popup.test.js

Команда проверена: 104 теста прошли, 0 упало
(51 тест извлечения текста/локального поиска, 40 тестов параметров
и 13 регрессионных тестов popup).

Независимость от часового пояса контейнера дополнительно проверена:

    docker compose -f compose.dev.yaml run --rm --no-deps -e TZ=America/Los_Angeles dev yarn mocha --require @babel/register --reporter dot src/utils/local-search.test.js src/utils/search-content.test.js

Результат: 51 тест прошёл, 0 упало. Запущенные серверы и браузер не нужны.
API, Redux и интерфейс эти команды пока не проверяют.

Проверка новых файлов без автоматического исправления:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn eslint src/utils/search-content.js src/utils/search-content.test.js src/utils/local-search.js src/utils/local-search.test.js
    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn prettier --check src/utils/search-content.js src/utils/search-content.test.js src/utils/local-search.js src/utils/local-search.test.js AGENTS.md

Правила демонстрационного поиска (не production-поискового движка):

- Все слова и фразы запроса обязательны; поиск подстрок без учёта регистра.
  Лингвистическая сегментация китайского текста и исправление опечаток не реализованы.
- Группы фильтров объединяются через AND, значения внутри группы через OR,
  включая теги. Счётчики фасетов исключают собственный фильтр группы
  и вычисляются до пагинации. Авторы берутся только из writers.
- Даты — календарные дни Тайбэя (UTC+08:00); обе даты диапазона включены.
  day — сегодня до текущего момента, week — сегодня и предыдущие 6 дней.
  month/year — с соответствующей даты предыдущего месяца/года до текущего
  момента; при необходимости дата ограничивается последним днём месяца.
  Неопубликованные, будущие и некорректно датированные статьи не выдаются.
- article:v2:photo соответствует photo; остальные стили — article.
  Явный search_type может переопределить тип, в том числе на infographic.
  Интерактивный материал автоматически не считается инфографикой.
- Просмотры неизвестны, если нет корректного view_count; значения не выдумываются.
  При сортировке popular неизвестные значения идут после известных.
- Время чтения — оценка: 400 иероглифов Han/мин плюс 200 остальных слов/мин.
  Результат помечен demo, а длительность чтения — как приблизительная.

### Тесты mock API и клиента поиска

Запуск без dev-серверов и браузера:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/mock-api/search.test.js src/api/search.test.js

В составе полного набора проверок:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/mock-api/search.test.js src/api/search.test.js src/utils/search-content.test.js src/utils/local-search.test.js src/utils/search-query.test.js src/utils/jai-popup.test.js

Полный набор проверен: 135 тестов прошли, 0 упало
(31 тест API/клиента и 104 теста предыдущих этапов).
Тесты Express используют временные порты на 127.0.0.1 внутри тестового
контейнера и закрывают серверы после завершения. Внешние HTTP-запросы
в тестах клиента перехватываются nock. Работающий сервис на 8080 не используется.

Проверка кода и форматирования без автоматического исправления:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn eslint src/constants/search.js src/testing-server.js src/mock-api/search.js src/mock-api/search.test.js src/api/search.js src/api/search.test.js
    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn prettier --check src/constants/search.js src/testing-server.js src/mock-api/search.js src/mock-api/search.test.js src/api/search.js src/api/search.test.js README.md AGENTS.md

ESLint проходит без ошибок; в существующем коде src/testing-server.js
остаются два предупреждения import/no-named-as-default-member.

Mock endpoints /v2/search, /filters, /authors, /tags, /suggestions и /popular
подключены только в testing-server. Подсказки берутся из заголовков;
популярные запросы — фиксированные примеры с source: demo-fixture.
Ошибки возвращаются JSON, а не redirect на HTML-страницу. История аккаунта
и поисковый интерфейс на этом этапе не подключены. Клиент получает
apiOrigin явно; автоматического fallback на mock при ошибке production API нет.

### Тесты Redux и общей фабрики store

Запуск новых тестов:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/redux/create-store.test.js src/redux/search.test.js

Полный набор с предыдущими этапами:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter dot src/redux/create-store.test.js src/redux/search.test.js src/mock-api/search.test.js src/api/search.test.js src/utils/search-content.test.js src/utils/local-search.test.js src/utils/search-query.test.js src/utils/jai-popup.test.js

Проверено: 169 тестов прошли, 0 упало
(34 теста Redux/store и 135 тестов предыдущих этапов).
Проверяются сохранение пакетных reducers/actions, авторизации, SSR cookies,
receipt RTK Query, изоляция store, восстановление сериализованного состояния,
TTL/LRU, дедупликация, отмена, гонки ответов и синхронные повторные вызовы
из подписчиков. Внешние HTTP-запросы клиента перехватываются nock.
Браузер и dev-серверы не нужны; SSR HTML и HMR в браузере не проверяются.

Проверки без автоматического исправления:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn eslint src/constants/search.js src/client.js src/express/middlewares/init-redux-store.js src/redux/create-store.js src/redux/create-store.test.js src/redux/search.js src/redux/search.test.js
    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn prettier --check src/constants/search.js src/client.js src/express/middlewares/init-redux-store.js src/redux/create-store.js src/redux/create-store.test.js src/redux/search.js src/redux/search.test.js AGENTS.md

Особенности интеграции:

- src/redux/create-store.js — общая фабрика для клиента и SSR. Сохраняет
  полный reducer map и middleware @twreporter/redux 8.5.0. Его внутренние
  импорты изолированы в адаптере; при обновлении пакета нужны проверки
  совместимости. Публичный twreporterRedux.reducers неполон: использовать
  только его для сборки корневого reducer нельзя.
- store.actions.fetchSearch(params, { force }) возвращает Promise с данными
  либо отклоняет его при ошибке/отмене. params — нормализуемое внутреннее
  состояние, не query string. URL остаётся источником применённых критериев;
  SSR-загрузчик подключён через src/data-loaders/search-page.js,
  интерфейс будет подключён следующим этапом.
- Кэш выдач — 60 секунд, максимум 20 записей, вытеснение LRU. Ошибки не
  кэшируются как успешные ответы. При неудачном обновлении старые данные
  могут остаться: интерфейс обязан учитывать status и error.
- store.actions.clearSearchCache() отменяет запросы и очищает кэш.
  Смена origins.api учитывается при следующем fetchSearch; селектор не
  возвращает данные другого origin. Поздние ответы после сброса игнорируются.
- Токены отмены и Promise хранятся отдельно для каждого store, не в Redux.
  После переноса SSR-состояния незавершённые запросы сбрасываются, готовый
  кэш сохраняется. История аккаунта и браузерное хранилище пока не подключены.

### Тесты SSR-загрузки поиска

Запуск новых тестов:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/data-loaders/search-page.test.js

Полный набор:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter dot src/data-loaders/search-page.test.js src/redux/create-store.test.js src/redux/search.test.js src/mock-api/search.test.js src/api/search.test.js src/utils/search-content.test.js src/utils/local-search.test.js src/utils/search-query.test.js src/utils/jai-popup.test.js

Проверено: 190 тестов прошли, 0 упало (21 новый и 169 предыдущих).
Тестируются реальные маршруты и data-loader middleware, нормализация URL,
ожидание API до продолжения SSR, пустая выдача, адаптация ошибок, изоляция
store и повторное использование кэша после передачи клиенту. Отдельный
HTTP-тест поднимает временный mock API на loopback-порту и закрывает его.
Проверен перенос спецсимволов через существующий HTML-компонент, включая
невозможность закрыть Redux script строкой из запроса. Эти тесты проверяют
загрузчик; проверки отображения карточек в Search описаны ниже.
Браузер, dev-серверы и сборка для этих тестов не нужны.

Проверки без автоматического исправления:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn eslint src/data-loaders/search-page.js src/data-loaders/search-page.test.js src/data-loaders/index.js src/routes.js
    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn prettier --check src/data-loaders/search-page.js src/data-loaders/search-page.test.js src/data-loaders/index.js src/routes.js README.md AGENTS.md

/search теперь загружает публичные результаты в request-local store до SSR.
Маршрут exact: вложенные неизвестные пути не запускают загрузчик поиска.
История запросов при SSR не записывается. Ошибки API, включая upstream 404,
адаптируются к payload.error.statusCode: 500 для существующего middleware;
они не означают отсутствие страницы /search. Пустая выдача — успех.
Необходим доступный endpoint /v2/search у настроенного origins.api:
production API в этом репозитории не реализован, fallback на mock отсутствует.

### Тесты собственного интерфейса поиска

SSR-компоненты и полный HTTP-проход через текущие store, data-loader и App:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/containers/Search.test.js

Полный серверный набор с предыдущими этапами и регрессией popup:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter dot src/utils/search-history.test.js src/containers/Search.test.js src/data-loaders/search-page.test.js src/redux/create-store.test.js src/redux/search.test.js src/mock-api/search.test.js src/api/search.test.js src/utils/search-content.test.js src/utils/local-search.test.js src/utils/search-query.test.js src/utils/jai-popup.test.js

Проверено: 227 тестов прошли, 0 упало (24 UI/SSR, 13 истории и 190 предыдущих).
HTTP-тест использует временный loopback-порт внутри контейнера; ответ API
перехватывается nock, метаданные Webpack — fixture. Генерируемые файлы
и запущенные dev-серверы не требуются.

DOM-взаимодействия запускаются отдельным процессом:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require ./src/test/setup-search-dom.js --require @babel/register --reporter spec src/components/search/search-interactions.test.js

Проверено: 32 теста прошли, 0 упало. Используется уже установленный jsdom,
без скачивания браузера и новых зависимостей. Bootstrap нужен до импорта
ReactDOM/Helmet: не объединяй эту команду с серверными тестами. Проверяются
черновик/submit, IME, очистка и фокус, сортировка, страницы, back/forward,
повторное использование SSR-кэша, loading/error/retry и fallback изображения.
Дополнительно проверяются группы фасетов и их счётчики, авторы/теги, типы,
нулевые выбранные значения, снятие/сброс, даты и ошибки диапазона,
восстановление контролов по истории, лимит выбора и сворачивание панели.
Ещё 8 проверок покрывают мобильное/desktop раскрытие, resize с переносом фокуса,
отсутствие matchMedia, раскрытие истории при ошибке удаления, фокус после обычной,
кэшированной и неудачной пагинации, отсутствие перехвата фокуса при ожидании,
вводе, смене сортировки и back. matchMedia в этих тестах подменён.
Это не проверка визуального вида, мобильной вёрстки или настоящего браузера.

Новый DOM-набор подсказок и истории — ещё одним отдельным процессом:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require ./src/test/setup-search-dom.js --require @babel/register --reporter spec src/components/search/search-discovery.test.js

Проверено: 23 теста прошли, 0 упало. Проверяются debounce 300 мс, минимум
3 Unicode-символа, IME, отмена и поздние ответы, смена origin, unmount,
стрелки/Enter/Escape, ARIA и прокрутка выбранной подсказки, безопасный текст,
ошибка discovery без поломки выдачи, demo-популярные запросы, нормализация,
дедупликация и лимит подсказок, запись/выбор/удаление истории, отказ storage,
ошибка удаления, события другой вкладки и logout. Подмена только axios.get;
валидация API-клиента настоящая. Серверы не нужны, внешних запросов нет.
Каждый DOM-файл запускай отдельно: после своего набора он закрывает
jsdom и восстанавливает globals. Не объединяй их в одну команду Mocha.

DOM-набор расширенных фильтров — отдельный процесс:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require ./src/test/setup-search-dom.js --require @babel/register --reporter spec src/components/search/search-filters-advanced.test.js

Этап 11: 26 проверок tag autocomplete, 0 упало. API-клиент/валидация настоящие,
подменяется только axios.get. Проверяются mount без запроса, локальные подсказки
пустого draft, 1 Unicode-символ/300ms, IME, отмена таймера/transport, поздние ответы,
смена origin/unmount, клавиатура/ARIA/scroll, pointer, удаление выбранных нулевых
и неизвестных тегов, лимит20, дедупликация/лимит предложений, ошибка/невалидный
API/no-match, безопасный текст, prototype-like IDs и изоляция подписей по origin.
Интеграция с Search проверяет URL/page reset, сохранение других условий,
back и отсутствие записей истории при выборе фильтра. Браузер и серверы не нужны.
На этапе 11 runner запускал 227+32+23+26 = 308 тестов, 0 упало.

### Виртуализация длинных списков (этап 12)

Проверки расчётов окна и SSR без window/document:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/utils/search-option-window.test.js

12 тестов: prefix offsets по ID, оценки/измерения высот, границы/overscan,
прокрутка к строке, oversized rows, все 1000 строк и checkbox в SSR/no-JS.
Файл включён в Server общего runner (теперь 239 серверных тестов).

DOM-набор — отдельный процесс, не объединять с другими DOM-файлами:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require ./src/test/setup-search-dom.js --require @babel/register --reporter spec src/components/search/search-options-window.test.js

15 тестов: порог40, ограниченный DOM для1000 значений, начало/конец прокрутки,
Tab/Shift+Tab по всему списку, стрелки/Home/End с пропуском disabled, selected
нулевые counts и ARIA list positions, сохранение фокуса при scroll, фильтрация
и сброс offset, удаление focused row, длинные строки/resize/scroll anchor,
fallback без ResizeObserver, cleanup и существующий tag activedescendant.
Размеры и ResizeObserver подменены: это не проверка настоящей вёрстки.

VirtualizedOptions применяется к длинным facet lists и tag suggestions только
после mount, при количестве >40. SSR/no-JS оставляет полный список. Высоты строк
измеряются, при resize сохраняется scroll anchor; активные/сфокусированные строки
не размонтируются при ручной прокрутке. Карточки статей НЕ виртуализированы:
остаётся пагинация по10, infinite scroll не добавлен. Новых зависимостей нет.
Общий runner: 239+32+23+26+15 = 335 тестов в пяти отдельных процессах.
2026-12-02 финальный запуск через Windows PowerShell 5.1 с -Reporter dot:
335 прошли, 0 упало, exit code0. Адресные ESLint и Prettier --check прошли,
PowerShell Parser — 0 ошибок, git diff --check — без ошибок. Новые файлы и
runner проверены на LF. Существующие предупреждения зависимостей не устранялись.

Проверки кода без автоматического исправления:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn eslint src/components/search/VirtualizedOptions.js src/components/search/FacetFilter.js src/components/search/FilterTags.js src/components/search/search-options-window.test.js src/utils/search-option-window.js src/utils/search-option-window.test.js src/test/search-browser-smoke.js
    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn prettier --check src/components/search/VirtualizedOptions.js src/components/search/FacetFilter.js src/components/search/FilterTags.js src/components/search/search-options-window.test.js src/utils/search-option-window.js src/utils/search-option-window.test.js src/test/search-browser-smoke.js README.md AGENTS.md

### Локальная история в Redux (этап 13)

История теперь находится в browser-only ветке searchHistory. Hook — тонкий фасад
над Redux; queries не дублируются в useState/runtime. Переиспользованы прежние
normalizer/load/save и versioned localStorage, лимит 10. Запись только при explicit
submit/selection; SSR, URL, фильтры и back/forward не записывают историю.

Общая фабрика store сохраняет package reducers/actions, receipt middleware и SSR
cookies. История из preloadedState всегда отбрасывается. Корневой reducer очищает
чужую/pending ветку до уведомления subscribers; selector дополнительно маскирует
scope и всегда пуст при SSR. Thunks проверяют текущий auth перед storage и после
него. Watcher перенесён в src/redux/watch-search-history-auth.js, подключён в client
с прежним HMR unsubscribe. Он сохраняет последнюю подтверждённую identity через
pending и удаляет только старый account key после подтверждённого logout/switch.
Это локальная защита приватности, не серверная авторизация или шифрование.

src/redux/ssr-state.js исключает searchHistory из HTML snapshot без мутации store.
DevTools sanitizers редактируют эту private branch и history actions, но НЕ весь
существующий Redux/auth и не публичный q в search cache/URL. Если storage недоступен,
история остаётся в памяти текущего browser store, включая client unmount/remount,
но не full reload. При возврате доступное storage перечитывается для обновлений
другой вкладки; ошибка чтения не уничтожает memory fallback. storage events другого
scope/sessionStorage игнорируются. Неудачное удаление явно показано; физическое
удаление запрещённого storage не гарантируется. Backend/history API не добавлялся.

Новый unit-набор вместе с проверками store и утилит:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/redux/search-history.test.js src/redux/create-store.test.js src/utils/search-history.test.js

Новый Redux-файл: 26 тестов, включая изоляцию store/scope, SSR без browser globals,
поддельный preload, нормализацию/лимит, memory fallback, ошибки чтения/удаления,
реальные AUTH_CLEAR/REQUEST_AUTH/AUTH_SUCCESS, pending/same-account/switch,
stale callbacks, logout вне Search, reentrant watcher/unsubscribe, snapshot/sanitizers.
Search.test.js теперь 25 тестов: добавлена реальная HTML-оболочка с private sentinel
в live store, которого нет ни в markup, ни в serialized state.

Discovery DOM запускается прежней отдельной командой: теперь 30 тестов, включая
Redux как источник UI, два hook consumers, remount со storage failure, обновление
storage за время отсутствия Search, чужие storage events, pending и stale callback.
Каждый DOM-файл по-прежнему запускать в отдельном процессе.

2026-12-02 полный PowerShell runner с -Reporter dot прошёл: 266 Server + 32 UI +
30 Discovery + 26 AdvancedFilters + 15 OptionWindow = 369 тестов, 0 упало, exit code 0.
Адресные ESLint и Prettier --check прошли; PowerShell Parser — 0 ошибок;
git diff --check — без ошибок. Новые файлы и runner проверены на LF.
Необязательный Chrome smoke теперь содержит 14 сценариев. На этапе 13 повтор
прошёл 9 ранних сценариев и остановился на guard свежести Redux history:
отданный search chunk не содержит hydrateSearchHistory (и VirtualizedOptions).
Маршрут /search отвечает HTTP 200, но новый браузерный код не проверен.
Сервисы не перезапускались, build не выполнялся. Первый запуск также показал,
что failure diagnostics могут скрыть исходную ошибку при недоступном localStorage;
диагностика исправлена, повтор показал явный stale-assets blocker. Скриншоты нового
поведения не получены; успешные старые 12 сценариев не подтверждают этапы 12/13.

Адресные проверки без автоматического исправления:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn eslint src/redux/search-history.js src/redux/watch-search-history-auth.js src/redux/ssr-state.js src/redux/search-history.test.js src/redux/create-store.js src/redux/create-store.test.js src/hooks/use-search-history.js src/utils/search-history.js src/utils/search-history.test.js src/client.js src/html.js src/containers/Search.test.js src/components/search/SearchHistory.js src/components/search/search-discovery.test.js src/test/search-browser-smoke.js
    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn prettier --check src/redux/search-history.js src/redux/watch-search-history-auth.js src/redux/ssr-state.js src/redux/search-history.test.js src/redux/create-store.js src/redux/create-store.test.js src/hooks/use-search-history.js src/utils/search-history.js src/utils/search-history.test.js src/client.js src/html.js src/containers/Search.test.js src/components/search/SearchHistory.js src/components/search/search-discovery.test.js src/test/search-browser-smoke.js README.md AGENTS.md

Чистые проверки истории отдельно:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/utils/search-history.test.js

13 тестов: нормализация, лимит, схема/повреждение/размер storage, ошибки чтения,
записи и удаления, изоляция scope, отсутствие browser globals, очистка на реальном
Redux AUTH_CLEAR и наблюдение смены аккаунта. Эти тесты входят в 227 выше.

Проверки без автоматического исправления:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn eslint src/constants/search.js src/client.js src/utils/search-history.js src/utils/search-history.test.js src/hooks/use-search-history.js src/hooks/use-search-discovery.js src/hooks/use-search-tags.js src/hooks/use-search-disclosure.js src/utils/media-query.js src/containers/Search.js src/containers/Search.test.js src/components/search src/test/setup-search-dom.js src/components/topic/search-box.js src/app.js
    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn prettier --check src/constants/search.js src/client.js src/utils/search-history.js src/utils/search-history.test.js src/hooks/use-search-history.js src/hooks/use-search-discovery.js src/hooks/use-search-tags.js src/hooks/use-search-disclosure.js src/utils/media-query.js src/containers/Search.js src/containers/Search.test.js src/components/search src/test/setup-search-dom.js src/components/topic/search-box.js src/app.js README.md AGENTS.md

ESLint: 0 ошибок; в существующих src/app.js и topic/search-box.js остаются
два предупреждения import/no-named-as-default. React предупреждает о defaultProps
в существующих SVG-компонентах; Browserslist — об устаревшей базе. Зависимости
для устранения этих предупреждений не обновлялись.

Google CSE удалён из Search и его глобальных CSS overrides. Применённые
критерии живут в URL, draft — локально. Подсказки и локальная история подключены.
SearchBox запрашивает discovery только после фокуса/ввода: от 3 Unicode-символов
через 300 мс, при пустом draft — popular. IME отменяет промежуточные запросы;
стрелки/Enter выбирают, Escape/blur закрывают. Текст/origin/blur/unmount отменяют
таймер и transport; ключ рендера и active-флаг защищают от старых ответов.
Ошибки подсказок не меняют статус выдачи. Популярные запросы mock помечены demo.

История — максимум 10 строк q в versioned localStorage, без фильтров, токенов
и SSR-сериализации. Запись только при явной отправке/выборе, не при открытии
URL, SSR, смене фильтров или back/forward. Гость и аккаунты разделены по scope;
при неопределённой авторизации история скрыта. Подписка watchSearchHistoryAuth
в src/client.js очищает предыдущий account key при наблюдаемых Redux logout/
смене аккаунта на любой странице; при HMR подписка снимается. Это не серверная
авторизация и не шифрованное хранилище. Если storage запрещён, удаления могут
не выполниться; личные записи другого scope в UI не показываются. Ручная ошибка
удаления явно отображается. Без storage новые запросы живут только в памяти
текущего browser Redux store, включая client unmount/remount, но не reload.
История слушает storage events других вкладок. Endpoint истории
не добавлялся: серверная/межустройственная история аккаунта не реализована.

2026-12-02 SearchBox дополнительно проверен в jsdom с реальными HTTP-запросами
к работающему mock API: получена 1 подсказка по префиксу настоящего fixture title,
выбрана стрелкой/Enter, затем получены 3 popular options с demo-пометкой. Axios
в этой smoke-проверке не подменялся. Это не запуск настоящего браузера;
визуальный вид, CORS в браузере и production-сборка не проверялись.

Generic Pagination не переиспользован: здесь нужны семантические SSR-ссылки
с rel=prev/next, а не кликабельные div.

Панель FilterPanel подключена: категории, writers, теги, тип и даты. Фасеты
берутся из текущей выдачи API, не из карточек страницы. Авторы имеют локальный
поиск по возвращённым фасетам. Теги — combobox с chips и удалённым getTags:
от 1 символа через 300ms, пустой focused draft использует текущие facets без
HTTP; ArrowUp/Down/Enter/Escape, IME, отмена и защита от старых ответов.
Глобальные lookup counts не показываются как counts текущих результатов.
Выбранные значения остаются доступными для снятия, лимит — 20 в группе.
Пока данных нет,
счётчики неизвестны, а не равны нулю. ActiveFilters снимает отдельные условия;
сброс всех фильтров сохраняет q и sort. Изменение условий сбрасывает page.
DateRangePicker применяет относительный период сразу; абсолютные даты —
по кнопке. Невалидный/обратный диапазон не меняет URL. Снятие даты очищает
обе границы и preset. Даты включают обе границы в часовом поясе Тайбэя.
Панель — нативный details, без модального focus trap; ниже desktop она
расположена над результатами. Фильтры и история открыты в SSR/без JS; после
mount ниже 992px сворачиваются. Ручное раскрытие сохраняется при обновлении
запроса, но пересечение desktop breakpoint синхронизирует состояние заново.
Перед скрытием сфокусированного контрола фокус переводится в summary.
Ошибка удаления истории раскрывает её. Явная пагинация переводит фокус
в регион результатов после успеха/ошибки, включая попадание в кэш; если
за время ожидания выбран другой контрол, фокус не перехватывается.
Ввод, фильтры и back/forward сами по себе фокус не переводят.

2026-12-02 все три набора повторно прошли: 227 серверных + 32 DOM-интерфейса +
23 DOM-discovery = 282 теста, 0 упало. На этапе 9 браузерный smoke обнаружил старый
search chunk у работающего Webpack: исходники были свежими, но touch и штатный
/webpack-dev-server/invalidate chunk не обновили. После перезапуска окружения
на этапе 10 подтверждено наличие use-search-disclosure и pendingFocus в отданном
JS; свежий код проверен Chrome 158 (описание воспроизводимого smoke ниже).
Прежний SyntaxError остаётся: material-symbols-outlined.woff2 подключается как
script. Это отдельная проблема dev-ресурсов, здесь не исправлена.

2026-12-02 дополнительно проверены URL type=photo, tag=missing-tag,
абсолютный диапазон и period=year через свежую SSR-цепочку с работающим
mock API и реальными метаданными Webpack. Все вернули 200 и содержали
панель, форму дат и активные условия в HTML. type=photo — 10 карточек,
остальные три запроса — пустая выдача на текущих старых fixtures.
Использовался временный порт внутри контейнера; серверы не перезапускались.

Дополнительно 2026-12-02 выполнены HTTP smoke-проверки свежей SSR-цепочки
с работающим mock API и реальными метаданными Webpack: обычный запрос
и вторая страница вернули 200/10 карточек, пустая выдача — 200/0 карточек;
Redux-состояние есть в HTML, CSE отсутствует. Использовался временный порт,
процессы на 3000/5050/8080 не перезапускались. Старый процесс на 3000
оставался с устаревшим store без search и возвращал /error/undefined.
На Windows/Docker изменения файлов могут не перезагрузить уже работающий
SSR-процесс; при таком симптоме нужен согласованный перезапуск окружения,
а не маскировка отсутствующего reducer пустыми данными.

### Общий PowerShell runner тестов поиска

Файл scripts/test-search.ps1 запускается на Windows из корня репозитория:

    powershell -NoProfile -File .\scripts\test-search.ps1
    powershell -NoProfile -File .\scripts\test-search.ps1 -Reporter dot

Это обёртка над Docker Compose: Node/Yarn/Mocha выполняются только внутри
контейнеров. Server, UI, Discovery, AdvancedFilters и OptionWindow — отдельные
процессы; не объединяй DOM-файлы.
По умолчанию dev-серверы и браузер не нужны, зависимости должны быть уже установлены.
Скрипт показывает полный вывод и итоговую таблицу с counts/status/seconds, сохраняет
логи наборов и results.json в новую папку search-tests-\* в Windows TEMP. Репозиторий
отчётами не засоряется. После ошибки набора остальные всё равно выполняются.
Код завершения: 0 — все запрошенные наборы прошли; 1 — провал набора либо нет
сводки тестов; 2 — ошибка настройки/обёртки. Пустые counts означают отсутствие
полной сводки, а не успешный запуск с нулём ошибок. Логи и JSON — UTF-8 без BOM;
сам ps1 — ASCII для совместимости с Windows PowerShell 5.1 без изменения политики
выполнения. PowerShell 7 не проверен.

Необязательный Chrome smoke требует уже работающих сервисов и подготовленного
Chrome debugging endpoint (см. следующий раздел):

    powershell -NoProfile -File .\scripts\test-search.ps1 -Browser -BrowserHttpUrl http://host.docker.internal:57084

Порт подставляется от текущего браузера, не считается постоянным. Endpoint также
можно передать через SEARCH_BROWSER_HTTP_URL. Без endpoint параметр -Browser
завершается с кодом 2 до запуска наборов. Скрипт не ставит зависимости, не
запускает/не останавливает сервисы, не выполняет build и старый screenshot suite.

2026-12-02 проверено через Windows PowerShell 5.1: -Reporter dot — 282 теста,
0 упало; -Browser с reporter spec по умолчанию — те же 282 теста и 11 Chrome
сценариев, 0 упало. JSON содержит реальные counts, duration и exit code каждого
набора. Отдельно подменённой командой docker проверены провал набора и код 0
без сводки Mocha: runner в обоих случаях возвращает 1 и продолжает остальные
наборы. Без endpoint -Browser возвращает 2. PowerShell Parser ошибок не нашёл.

### Сквозной браузерный smoke поиска

На этапе 11 сценарий tag lookup не удалось проверить из-за старого chunk;
попытка согласованного restart была заблокирована средой и не выполнялась.
На этапе 12 запущенные сервисы уже отдавали tag autocomplete: все12 сценариев
предыдущей версии прошли, включая настоящий tag lookup, keyboard selection,
URL/sort/page reset и удаление chip.

Теперь добавлен13-й сценарий с синтетическими фасетами по1000 значений:
категории/авторы/теги, длинные названия, bounded DOM, Tab/Home/End, фокус,
activedescendant и mobile375px. Попытка запуска: 9 сценариев прошли, новый
остановился на ожидании data-windowed. Проверка отданного search chunk подтвердила:
use-search-tags есть, VirtualizedOptions/data-windowed отсутствуют. Это блокер
свежести dev assets, не успешная браузерная проверка виртуализации. Добавлено
раннее понятное сообщение о необходимости свежих assets. Перезапуск сервисов
и production build на этапе 12 не выполнялись. Перед повторением нужен ручной
перезапуск dev; не считать jsdom-проверки проверкой браузерной вёрстки.

Файл src/test/search-browser-smoke.js запускается обычным Node 24 в работающем
контейнере. Использует установленный Puppeteer и подключается к уже запущенному
Chrome через явно заданный HTTP endpoint remote debugging. Это не установка
браузера: Chrome, отдельный временный профиль и доступность endpoint из Docker
нужно подготовить отдельно. Не публикуй remote debugging в общедоступную сеть.
Скрипт не создаёт пробросы портов, не запускает/не закрывает браузер и сервисы.

Проверенная команда (порт относится к текущему тестовому Chrome; при повторении
подставь порт своего debugging endpoint):

    docker compose -f compose.dev.yaml exec -T -e SEARCH_BROWSER_HTTP_URL=http://host.docker.internal:57084 dev node src/test/search-browser-smoke.js

Условия: приложение 3000, Webpack 5050 и mock API 8080 уже работают со свежими
исходниками. Скрипт создаёт свой incognito context и закрывает только его;
обычный профиль, аккаунт и история пользователя не используются. Внешние
запросы блокируются, локальные SSR/API/assets настоящие. Для retry специально
подменяется клиентский ответ503, а для windowing — успешный ответ с синтетическими
фасетами1000. Длинная история также синтетическая; это не реальные данные архива.
Скриншоты пишутся в новый /tmp/search-browser-smoke-\* внутри контейнера,
точный путь выводится в конце. Не добавляй эти изображения в git автоматически.

2026-12-02: 11 сценариев прошли, 0 упало; повтор после make build и восстановления
dev-окружения также успешен. Проверены исходный SSR HTML для обычной/второй
страницы, пустой выдачи, типа, тега и дат; direct URL/refresh; back/forward;
фильтры/активные условия и сброс page; реальные title suggestions/стрелки/Enter;
пустая выдача; клиентский 503/retry; SSR-карточки, details и ссылки без JS;
отсутствие CSE-запросов и новых uncaught exceptions. Пагинация переводит фокус
в результаты. Скриншоты desktop 1280px, mobile 375px, открытых фильтров и подсказок
просмотрены; горизонтального overflow нет, длинная история не скрывает выдачу.

Консоль не полностью чистая: известный SyntaxError шрифта, загруженного как
script, явно выводится как KNOWN и не входит в проверку новых исключений.
Заблокированные внешние ресурсы означают, что CDN-картинки, шрифты и аналитика
не проверены. Это не pixel-baseline тест, не полный аудит доступности, не
проверка реального production API и не гарантия работы остальных страниц.

Проверка скрипта и документации без автоматического исправления:

    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn eslint src/test/search-browser-smoke.js
    docker compose -f compose.dev.yaml run --rm --no-deps dev yarn prettier --check src/test/search-browser-smoke.js README.md AGENTS.md

### Ограничения стандартных команд

- yarn test пока только выводит сообщение и не запускает тесты.
  Для проверок используй явную команду выше.
- README описывает явные команды Mocha; цели make test в Makefile нет.
- Успешный запуск одного тестового файла не означает,
  что проверены все функции приложения.

### Браузерные тесты

- Screenshot-тесты находятся в src/test/screenshot.test.js.
- Команда make ui-test в текущем Docker-окружении ещё не проверена.
- PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true отключает загрузку
  браузера при установке зависимостей.
- Для запуска браузерных тестов требуется отдельная настройка.

### Отчётность

После изменений запускай соответствующие тесты.
Указывай выполненную команду, количество прошедших и упавших
тестов, причины ошибок и то, что не было проверено.

Обновляй этот раздел при изменении команд или условий запуска.

## Coding guidelines

- Сначала изучай существующий код и переиспользуй его решения.
- Следуй .editorconfig, .prettierrc и .eslintrc.
- Отступы: 2 пробела. Кодировка: UTF-8. Окончания строк: LF.
- Одинарные кавычки, без точек с запятой.
- Учитывай серверный рендеринг: window и document
  недоступны на сервере.
- Не изменяй node_modules вручную.
- Не обновляй зависимости и yarn.lock вне задачи без согласования.
- Не выполняй массовое форматирование и посторонний рефакторинг.
- Учти: make lint запускает ESLint с --fix и изменяет файлы.

## Документирование

- Объясняй в комментариях причины нетривиальных решений.
- Для сложных функций документируй параметры, результат
  и ограничения; используй JSDoc, когда это полезно.
- При изменении запуска и установки обновляй README.md.
- При обнаружении важных особенностей окружения обновляй AGENTS.md.
- Не сохраняй пароли, токены и другие секреты в коде и документации.

## Порядок работы

1. Изучи связанные файлы, существующие решения и тесты.
2. Для нетривиальных изменений сначала предложи план,
   не меняя код приложения.
3. После согласования реализуй ограниченное изменение.
4. Добавь или обнови соответствующие тесты.
5. Выполни проверки и проверь git diff.
6. Не выполняй push, deployment и разрушительные действия
   без отдельного разрешения.

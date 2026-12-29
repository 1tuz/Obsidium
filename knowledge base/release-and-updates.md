# Релиз и автообновление

## Установка и удаление одной командой

После публикации релиза приложение можно установить без клонирования репозитория. На Apple Silicon macOS и Ubuntu 24 x64 Bash-скрипт выбирает подходящий пакет:

```bash
curl -fsSL https://raw.githubusercontent.com/1tuz/Obsidium/main/scripts/install.sh | bash
```

На macOS скрипт устанавливает `Obsidium.app` в `~/Applications`, на Ubuntu устанавливает `.deb`
через `dpkg`. Удаление:

```bash
curl -fsSL https://raw.githubusercontent.com/1tuz/Obsidium/main/scripts/uninstall.sh | bash
```

На Windows x64 используйте PowerShell:

```powershell
irm https://raw.githubusercontent.com/1tuz/Obsidium/main/scripts/install.ps1 | iex
irm https://raw.githubusercontent.com/1tuz/Obsidium/main/scripts/uninstall.ps1 | iex
```

Windows-скрипты скачивают точный x64 NSIS asset последнего опубликованного релиза и используют
запись удаления Obsidium текущего пользователя. Все три варианта работают с опубликованным GitHub
Release, не с черновиком; они не удаляют vault, Markdown-файлы, вложения или данные приложения.

## Статус: обязательно соблюдать

Исходный код и бинарники живут в **разных местах**. `git push` не публикует
установщик. Updater качает файлы только с **публичного** GitHub Release.

CI строит фильтры по полному diff относительно `main` для PR и push без открытого PR. Документы
проходят только `git diff --check`. Frontend получает проверку типов и Vitest-тесты по графу
зависимостей; общие CSS, конфигурация и npm-зависимости запускают весь Vitest-набор. Для Rust
проверяется форматирование и тесты изменённых пакетов; изменения core и Cargo-зависимостей
проверяют workspace. Новый push отменяет устаревшую проверку. Сборки установщиков запускаются только
для релиза. Политика подписи macOS описана в [[cross-platform-build]].

Node.js нужен только GitHub Actions для сборки. Пользователю он не нужен: Tauri updater
скачивает подходящий пакет для платформы из публичного Release.

## Два репозитория

| Репозиторий | Доступ | Содержимое |
|-------------|--------|------------|
| [1tuz/Obsidium](https://github.com/1tuz/Obsidium) | **public fork** | исходники, Actions, установщики и `latest.json` |
| [Freaction/Aquilum](https://github.com/Freaction/Aquilum) | **upstream** | исходный проект; ежедневная сверка изменений ядра |

Updater смотрит сюда:

```
https://github.com/1tuz/Obsidium/releases/latest/download/latest.json
```

## Номер и сборка после слияния

С версии 0.61 публичный номер содержит одну точку и две цифры после неё. За 0.61 идёт 0.62, за 0.99 следует 1.00, затем 1.01. Переход с опубликованной v0.5.49 разрешён только на v0.61. Тег, имена пакетов, версия Finder и интерфейс используют короткий номер. npm, Cargo, Tauri и поле version в latest.json требуют SemVer. Там 0.61 записывается как 0.61.0, а 1.01 как 1.1.0. Нулевой patch не увеличивается. Скрипт `node scripts/public-version.mjs` проверяет согласованность манифестов и печатает публичный номер.

После автоматического слияния CI передаёт SHA созданного коммита в `build-macos-app.yml`. При обновлении отставшей ветки сборка ждёт фактического слияния. Такой вызов не зависит от того, создаст ли GitHub событие push при записи ботом. В артефактах CI хранится проверочный DMG для Apple Silicon с подписью ad hoc и контрольной суммой. Этот пакет не публикуется через автообновление. Релиз требует штатного сертификата и проверки всех платформ.

## Публикация релиза

После слияния в main подготовьте macOS на Apple Silicon с ключом srelens Dev Codesign в Keychain. В чистой рабочей копии с установленными зависимостями выполните из корня проекта следующие команды. HEAD должен совпадать с проверенным commit в fork/main.

```bash
version="$(node scripts/public-version.mjs)" || exit 1
git fetch fork main --tags
test "$(git rev-parse HEAD)" = "$(git rev-parse fork/main)" || exit 1
node scripts/validate-release.mjs "v$version" "$(gh api repos/1tuz/Obsidium/releases/latest --jq .tag_name)" || exit 1
scripts/prepare-signed-macos.sh || exit 1
gh release create "v$version" ".artifacts/Obsidium_${version}_aarch64.app.tar.gz" --repo 1tuz/Obsidium --target "$(git rev-parse HEAD)" --draft --title "Obsidium $version" --generate-notes || exit 1
git tag "v$version" && git push fork "refs/tags/v$version"
```

Для тега v* GitHub проверяет версии, ancestry, подпись, отпечаток вложенных исполняемых файлов, идентификатор приложения и подписанный идентификатор дерева obsidium-app. Затем собирает DMG, Windows NSIS и Linux deb, подписывает пакеты обновления, проверяет minisign и latest.json. После сверки загруженных файлов публикует черновик. Для повтора после временной ошибки выберите тот же тег в Release all platforms. Опубликованный релиз защищён от перезаписи. Ключ подписи приложения в GitHub не передаётся.

### Проверка полноты релизного коммита

Перед созданием `vX.YY` выясни последний опубликованный release tag именно в fork `1tuz/Obsidium`.
Новый тег должен быть его потомком: иначе GitHub соберёт старую историю и может потерять уже
выпущенные изменения. Убедись, что нужные для релиза коммиты и правки входят в историю и diff
нового тега, а версии в `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `Cargo.lock` и
`tauri.conf.json` соответствуют тегу. Перед завершением сверь удалённые branch и tag с ожидаемым
commit. Push тега только запускает workflow; он не доказывает успешную сборку или публикацию.
Изменённые workflow-файлы проверяй YAML-парсером с обнаружением повторяющихся ключей: GitHub
отклоняет такие файлы, даже если обычный парсер молча принимает последнее значение.

Проверки ancestry и набора изменений:

```bash
git merge-base --is-ancestor <последний-релизный-тег> <новый-тег>
git log --oneline <последний-релизный-тег>..<новый-тег>
git diff --stat <последний-релизный-тег>..<новый-тег>
git ls-remote fork refs/heads/<ветка> refs/tags/<новый-тег>
```

macOS workflow выпускает DMG для ручной установки и `.app.tar.gz` с подписью для Tauri updater.
Linux- и Windows-пакеты в отдельный macOS-релиз не попадают.

### Сборка sidecar

`scripts/prepare-cli-sidecar.mjs` — единственная реализация сборки CLI sidecar для бандла: внутренний
пакет Cargo называется `obsidium-cli-package`, а его исполняемый target остаётся `obsidium`. Скрипт
кладёт бинарь в `src-tauri/binaries/obsidium-<triple>`, а для macOS —
`src-tauri/binaries/obsidium-cli-<triple>`, чтобы он не столкнулся с GUI `Obsidium` на файловой системе
без учёта регистра. `tauri.macos.conf.json` задаёт это имя только для macOS; CLI-команда остаётся
`obsidium` на всех платформах. Флаг `--app-target` переключает
`src-tauri/target` на junction `.artifacts/cargo-release` до сборки, `--target` задаёт трипл, повторный
вызов ничего не меняет.

Почему нельзя вернуть прямой `cargo build` в workflow: `npm run tauri build` отказывается работать,
если `src-tauri/target` не тот junction, которым он управляет. Голый `cargo build` с манифестом
`src-tauri` создаёт настоящий каталог, и следующий шаг падает до компиляции приложения. Поэтому шаг
sidecar идёт через скрипт; `beforeBuildCommand` вызывает его же и после переключения junction просто
переиспользует результат.

Helper подключается через `pathToFileURL`: на Windows динамический `import()` с сырым путём `D:\…`
принимает букву диска за URL-схему и падает с `ERR_UNSUPPORTED_ESM_URL_SCHEME`.

`sync-version.mjs` переписывает версии в манифестах и после этого обновляет `Cargo.lock` через
`cargo metadata`: без этого следующий шаг с `--locked` падает на устаревшем lock. Релизный preflight
(`scripts/validate-release.mjs`) требует совпадения с тегом и для `core/Cargo.toml`, и для записи
`obsidium-core` в `Cargo.lock`, чтобы такой рассинхрон падал в preflight, а не в сборке.

Чтобы updater предложил установку, увеличь версию приложения перед запуском: повторная публикация
того же номера версии не считается обновлением. Приватный updater key хранится в GitHub Secret
`TAURI_SIGNING_PRIVATE_KEY`; публичный ключ хранится в `tauri.conf.json`.

## Исходники и лицензия

Код открыт под **AGPL-3.0-only** (`LICENSE` в корне, поле `license` в `package.json` и
`Cargo.toml`). AGPL выбрана потому, что, в отличие от GPL, обязывает открыть изменённый код и
тех, кто отдаёт приложение пользователям как сетевой сервис: взять Obsidium, доработать и
продавать закрытым SaaS нельзя. `-only`, а не `-or-later`: условия не меняются будущими
версиями лицензии без решения автора. Автор как единственный правообладатель сохраняет право
выдавать отдельную коммерческую лицензию; если начнём принимать чужие pull request, без
соглашения контрибьютора (CLA) это право на их код теряется.

### Быстрый CI, ночные проверки и upstream

`CI` запускается на push в ветки, кроме `main`, на PR в `main` и вручную. Если PR уже открыт, push-run
пропускает проверки: их запускает PR workflow с полным diff относительно `main`. События push и PR
имеют отдельные concurrency-группы, поэтому повторные запуски одного типа отменяются, а активный PR
gate не отменяется соседним push-run. Push без PR проверяет весь diff ветки относительно `main`. Push
владельца открывает или сливает PR только после успешной quality gate. `main` защищён обязательным PR и
проверкой `Quality gate`; число обязательных одобрений равно нулю, чтобы автомерж владельца мог
завершиться после gate. Созданный через `GITHUB_TOKEN` PR сам не запускает новый workflow, поэтому
push-run сначала проверяет тот же commit и только затем запрашивает merge. В upstream workflow PR
создаётся через `GITHUB_TOKEN`, после чего `workflow_dispatch` явно запускает полную lightweight
проверку; синхронизация больше не пишет прямо в `main`.

Фильтры находятся в `.github/filters.yml`; `scripts/test-ci-routing.rb` проверяет документацию, CSS,
TypeScript, Rust, npm/Cargo-зависимости и смешанные изменения. Изменения workflow проходят
`actionlint` и YAML-проверку с обнаружением дублирующихся ключей.

`Nightly full tests` запускается каждый день в 23:00 UTC, что соответствует 02:00 при UTC+3. Он
проверяет полный Vitest, TypeScript, frontend build, весь Rust workspace и сценарии установщика.
Ночной workflow ничего не публикует и не собирает установщики.

Истории `main` и опубликованного `v0.3.7` расходились после `d215700`: в обеих были уникальные
коммиты. Их объединили merge-коммитом, сохранив исходные коммиты и сам опубликованный тег. Тег и
релиз `v0.3.7` не переписывались; новые релизы обязаны продолжать ancestry последнего опубликованного
тега.

## Подпись

- **Публичный ключ** — `tauri.conf.json` → `plugins.updater.pubkey` (в git)
- **Приватный** — `~/.tauri/obsidium.key` локально и GitHub Secret `TAURI_SIGNING_PRIVATE_KEY`
- **Пароль** — `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` только если ключ защищён паролем

Updater проверяет minisign до установки. Без ключа или с чужой подписью
апдейт отклонится. Это не Authenticode/SmartScreen — сертификат Windows на
обновления не влияет.

## Как работает updater у пользователя

Настройки → Система → Обновления. По умолчанию включено «Обновлять автоматически»
(`updates.auto` в `settings.json`): при запуске приложение само проверяет и ставит новую версию.
Если выключить, автоматической проверки нет, а в той же секции появляется кнопка «Проверить
обновления»; когда на GitHub есть версия новее, кнопка становится «Установить». Настройка
действует со следующего запуска: автоматическая проверка идёт ровно один раз, при старте.

1. `latest.json`; офлайн/ошибка сети — при автообновлении тихий пропуск, при ручной проверке —
   сообщение с причиной
2. Версия на GitHub новее → splash «Загружаем обновление» с процентами
3. Качается `setup.exe`, проверка подписи
4. NSIS тихо: `installMode: quiet` → `/S /R`, без окна установщика → перезапуск

Механизм один на оба пути (`src-tauri/src/updater.rs`): `check_for_update` спрашивает версию,
`install_update` заново проверяет и ставит. Повторная проверка перед установкой дешевле, чем
хранить найденное обновление между вызовами, и не даёт поставить то, что успели отозвать.
Установка защищена флагом `INSTALLING`: второй вызов, пока идёт первый (двойной щелчок или щелчок
во время автообновления), ничего не делает.

### Прогресс идёт через `Channel`, автообновление запускает фронт

`install_update` принимает `tauri::ipc::Channel<UpdateProgress>` и шлёт в него `downloading`
(размер куска и общий размер) и `installing`. Фронт (`src/modules/updates`) копит байты в маленьком
сторе, `UpdateSplash` читает его через `useSyncExternalStore`. Splash одинаково показывается и при
автообновлении, и при ручной установке из настроек.

Автообновление при старте запускает фронт (`installUpdateOnStartup` в `App`, один раз после первой
загрузки настроек), а не `setup()` в Rust. Раньше backend сам стартовал установку в `setup()` и
слал глобальные события `obsidium://update-status`; они уходили до того, как WebView загрузился и
подписался, событие «downloading» терялось, и splash не появлялся вовсе: приложение молча
закрывалось на установку. Канал привязан к конкретному вызову, поэтому потерять начало нельзя.
Вернуть запуск в `setup()` — значит вернуть эту гонку.

### Установка тихая, прогресс показывает splash

Установщик работает в `quiet` (`/S /R`): никаких окон и подтверждений, после установки приложение
перезапускается само. Видимую часть берёт на себя `UpdateSplash` — проценты загрузки и «Устанавливаем».
Между закрытием приложения (Windows закрывает его сразу после запуска установщика) и перезапуском
несколько секунд не видно ничего — это осознанная цена фоновой установки. В 0.2.0 был `passive` с
окном NSIS; владелец вернул тихий режим: окно установщика выглядело как просьба что-то подтвердить.
С точки зрения Defender разницы почти нет — ложное `Wacatac!ml` снимает только подпись Authenticode.

Плагин updater есть только в release-сборке (`--features updater`). В dev модуль подставляет
заглушку того же вида, и команды отвечают `unavailable` — настройки показывают «доступно только в
установленной версии», а не ошибку сети.

Зависимость `tauri-plugin-updater` в `Cargo.toml` объявлена `optional = true`, а фича
`updater = ["dep:tauri-plugin-updater"]` её включает: dev-сборка и `cargo test` плагин не
компилируют вовсе. В capability `default.json` разрешения `updater:default` нет: фронтенд не зовёт
JS-API плагина, проверку и установку делают наши команды `check_for_update` / `install_update` из
Rust, а им ACL не нужен. Что сломается, если вернуть `updater:default`: сборка без фичи падает в
`tauri-build` («Permission updater:default not found»), потому что плагина в ней нет. Обе сборки
проверяются `cargo check` и `cargo check --features updater`.

Конфиг: `nsis.installMode: currentUser` (профиль пользователя, без UAC) +
`plugins.updater.windows.installMode: quiet`.

Код: `src-tauri/src/updater.rs`, `src/modules/updates`, `src/components/Settings/sections/SystemSection.tsx`,
`src/components/Common/UpdateSplash.tsx`.

## Предупреждения Windows («троян», SmartScreen)

Установщик не подписан сертификатом Authenticode. Подпись minisign проверяет только updater, Windows
о ней не знает. Отсюда два разных предупреждения:

- **SmartScreen** («Windows защитила ваш компьютер») — у файла нет репутации. Лечится только
  подписью Authenticode: OV-сертификат копит репутацию постепенно, EV или Azure Trusted Signing дают
  её почти сразу.
- **Defender** («Trojan:Win32/…», обычно `Wacatac`/`Sabsik` с суффиксом `!ml`) — ML-эвристика на
  неподписанный exe, который другой процесс скачивает во временную папку и запускает. Локальная
  проверка `MpCmdRun -Scan` установщика 0.1.9 угроз не нашла, значит срабатывает поведение, а не
  сигнатура. Каждую такую сборку можно отправить как ложное срабатывание:
  https://www.microsoft.com/wdsi/filesubmission (Software developer → Incorrectly detected).
  Надёжно убирает проблему только подпись Authenticode.

## Автозапуск

`tauri-plugin-autostart` пишет в `HKCU\...\CurrentVersion\Run` значение с именем продукта
(`Obsidium`) и путём к текущему exe. Имя одинаковое у dev и release, поэтому включение автозапуска в
dev перезаписывало запись путём к `target\debugquilum-app.exe`, и при входе в Windows стартовала
dev-сборка (или ошибка, если её папки уже нет). Поэтому:

- в dev переключатель выключен с подсказкой «доступно только в установленной версии»;
- release при старте, если автозапуск включён, переписывает запись на свой текущий путь
  (`src-tauri/src/autostart.rs`) — это лечит старые записи и переустановку в другую папку.

## Windows: только NSIS, не MSI

Updater обязан получать NSIS (`*-setup.exe`). MSI в quiet зависает на
«Приложение откроется автоматически» (нужен UAC / другой путь установки).

Локальный `release:local` кладёт в `latest.json` правильный URL на setup.exe.
В `bundle.targets` MSI нет (`nsis`, плюс пакеты других ОС на будущее).

| Ключ | Смысл |
|------|--------|
| `windows-x86_64` | то, что качает updater — должен быть setup.exe |
| `windows-x86_64-nsis` / `-msi` | явные слоты; дефолтный слот важнее |

## Тест автообновления

1. Поставить старую release-сборку (не dev)
2. Выпустить новую тегом `v*` и опубликовать черновик в Obsidium
3. Запустить старую без переустановки
4. Splash с процентами → окно NSIS с прогрессом → перезапуск на новой версии
5. В `latest.json` у `windows-x86_64.url` — `*-setup.exe`, не `.msi`

## Частые ошибки

| Симптом | Причина | Решение |
|---------|---------|---------|
| GitHub Actions не собрал пакет | Ошибка в конкретном job/step | Откройте лог job и исправьте причину до выпуска |
| `latest.json` → 404 | Release не опубликован | Publish в Obsidium |
| Скачало 100%, зависло на «откроется автоматически» | В манифесте был MSI | Исправить пакет Windows и выпустить новую версию |
| Updater молчит в dev | Норма | Нужна release-сборка |
| «No private key» | Нет ключа/пароля | `obsidium.key` + `setx TAURI_SIGNING_PRIVATE_KEY_PASSWORD` |
| `failed to decode base64 secret key` | Битый ключ в env | Перечитать файл ключа без лишних пробелов |

# Заливка VibeLauncher на GitHub

## Вариант 1 — GitHub Desktop (проще всего)

1. Скачай и установи **GitHub Desktop**.
2. Войди в свой GitHub-аккаунт.
3. `File → Add local repository`.
4. Выбери папку:
   ```text
   C:\Users\USERR\OneDrive\Документы\deepseek-harness\default-workspace\VibeLauncher
   ```
5. GitHub Desktop скажет, что это не репозиторий — нажми **Create repository**.
6. В поле Summary напиши `VibeLauncher 3.0.0`, нажми **Commit to main**.
7. Нажми **Publish repository**.
8. Выбери **Public** и сними галочку с `Keep this code private`.
9. Готово: код на GitHub.

`node_modules`, `dist`, `data`, `.runtime` уже исключены через `.gitignore`. Их заливать не нужно.

## Вариант 2 — через сайт GitHub

1. Создай пустой репозиторий `VibeLauncher`, **Public**.
2. Открой папку проекта в проводнике.
3. Выдели **только**:
   - `src`
   - `ui`
   - `resources`
   - `scripts`
   - `test`
   - `docs`
   - `installer`
   - `build`
   - `.github`
   - `main.js`, `preload.js`
   - `package.json`, `package-lock.json`
   - `README.md`, `CHANGELOG.md`, `LICENSE`, `THIRD-PARTY.md`
   - `.gitignore`, `.gitattributes`
4. Перетащи их на страницу GitHub-репозитория.
5. Нажми **Commit changes**.

Не заливай `node_modules`, `dist`, `data`, `.runtime` — они слишком большие и содержат личные данные.

## Установщик

Установщик **не коммитится в обычный Git**:

```text
dist\setup\VibeLauncher-Beta-Test-3.0.0-Setup.exe
```

Он весит 158 МБ, GitHub не примет его как обычный файл. Его нужно загрузить в **Releases**:

```text
Releases → Draft a new release
Tag: v3.0.0
Title: VibeLauncher Beta 3.0.0
Attach: VibeLauncher-Beta-Test-3.0.0-Setup.exe
Publish release
```

## Автоматическая сборка релиза

В проекте есть workflow:

```text
.github/workflows/release.yml
```

После заливки кода:

1. Создай тег:
   ```powershell
   git tag v3.0.0
   git push origin v3.0.0
   ```
2. GitHub Actions сам:
   - установит зависимости;
   - прогонит тесты;
   - соберёт portable и Setup;
   - создаст Release;
   - прикрепит Setup, `latest.json` и `CHECKSUMS.txt`.

Если Git не установлен — тег можно создать через GitHub Desktop: `History → Create tag`, затем `Push`.

## Настройка обновлятора

В лаунчере:

```text
Настройки → Загрузки → GitHub-репозиторий
```

Укажи:

```text
твой_ник/VibeLauncher
```

Сохрани и нажми «Проверить». После публикации следующего релиза `v3.0.1` обновление появится в лаунчере.

## Что не должно попасть в Git

- `node_modules/`
- `dist/`
- `dist/VibeLauncher/data` — там аккаунты, миры и токены
- `.runtime/`
- `*.log`
- `*.pfx` — сертификаты
- `release/`

Эти пути уже в `.gitignore`.

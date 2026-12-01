/**
 * Step 6.5: minimal interface localisation helper.
 *
 * The server exposes the Foundry-compatible `pf2e.json` dictionary through
 * `GET /api/i18n?lang=ru`. Keys use the familiar dotted path:
 *
 *   t("PF2E.ArmorClassLabel") -> "Класс брони"
 *
 * English returns the optional English fallback (or the key itself), because
 * the compendium build only ships a Russian interface dictionary. The module
 * keeps one global language so plain JS modules can call `t()` without React.
 *
 * Step 6.7: `useTranslation()` is the React-facing wrapper. It subscribes to
 * the global language revision (published by StoreContext whenever the user
 * changes the Settings language) so every component that calls `t()` re-renders
 * immediately, without a page reload.
 */

import { useSyncExternalStore } from "react";

export const SUPPORTED_LANGUAGES = Object.freeze(["ru", "en"]);
export const DEFAULT_LANGUAGE = "ru";
export const LANGUAGE_STORAGE_KEY = "pf2e.language";

/**
 * Step 6.8: platform strings that do not exist in the official Foundry
 * `pf2e.json` dictionary (Scenes, Combat, Journals, Settings, compendium
 * filter captions, scene context-menu items, ...).
 *
 * Values are `[ru, en]`. `translate()` consults this table before the loaded
 * Foundry dictionary, so the VTT chrome follows the RU/EN switch even when no
 * `/api/i18n` response is available (for example before the first fetch or in
 * unit tests).
 */
export const PLATFORM_TRANSLATIONS = Object.freeze({
  // ----------------------------------------------------------- common chrome
  "PF2E.Platform.Common.Close": ["Закрыть", "Close"],
  "PF2E.Platform.Common.Cancel": ["Отмена", "Cancel"],
  "PF2E.Platform.Common.Create": ["Создать", "Create"],
  "PF2E.Platform.Common.Delete": ["Удалить", "Delete"],
  "PF2E.Platform.Common.Name": ["Название", "Name"],
  "PF2E.Platform.Common.Folder": ["Папка", "Folder"],
  "PF2E.Platform.Common.Search": ["Поиск", "Search"],
  "PF2E.Platform.Common.Loading": ["Загрузка…", "Loading…"],
  "PF2E.Platform.Common.NothingFound": ["Ничего не найдено.", "Nothing found."],
  "PF2E.Platform.Common.None": ["Нет", "None"],
  "PF2E.Platform.Common.Yes": ["Да", "Yes"],
  "PF2E.Platform.Common.No": ["Нет", "No"],
  "PF2E.Platform.Common.GMOnly": ["Только Мастер", "GM only"],
  "PF2E.Platform.Common.RenderError": ["Ошибка рендера", "Render error"],
  "PF2E.Platform.Common.Retry": ["Повторить", "Retry"],

  // ---------------------------------------------------------------- chat
  "PF2E.Platform.Chat.Title": ["Чат", "Chat"],
  "PF2E.Platform.Chat.MessagesTitle": ["Сообщений в логе", "Messages in the log"],
  "PF2E.Platform.Chat.Empty": [
    "Сообщений пока нет. Введите текст или бросьте кубик из HUD.",
    "No messages yet. Type a message or roll dice from the HUD.",
  ],
  "PF2E.Platform.Chat.Placeholder": [
    "Сообщение…  /r 1d20  (Shift+Enter — новая строка)",
    "Message…  /r 1d20  (Shift+Enter for a new line)",
  ],
  "PF2E.Platform.Chat.DropHint": [
    "Перетащите сюда PNG или JPEG, чтобы прикрепить картинку.",
    "Drop a PNG or JPEG here to attach an image.",
  ],
  "PF2E.Platform.Chat.Uploading": [
    "Загрузка изображения…",
    "Uploading image…",
  ],
  "PF2E.Platform.Chat.VisibilityAria": [
    "Видимость сообщения",
    "Message visibility",
  ],
  "PF2E.Platform.Chat.Visibility.Public": ["Публичное", "Public"],
  "PF2E.Platform.Chat.Visibility.Gm": [
    "Только для мастера",
    "GM Only",
  ],
  "PF2E.Platform.Chat.Visibility.Blind": [
    "Слепой бросок",
    "Blind Roll",
  ],
  "PF2E.Platform.Chat.Visibility.Self": [
    "Только для себя",
    "Self Only",
  ],
  "PF2E.Platform.Chat.Visibility.PublicTitle": [
    "Публичное сообщение — видят все",
    "Public message — everyone can see it",
  ],
  "PF2E.Platform.Chat.Visibility.GmTitle": [
    "Только для мастера — видят только мастера",
    "GM only — only the GM can see it",
  ],
  "PF2E.Platform.Chat.Visibility.BlindTitle": [
    "Слепой бросок: результат видят мастер и автор",
    "Blind roll: the GM and the author see the result",
  ],
  "PF2E.Platform.Chat.Visibility.SelfTitle": [
    "Только для себя — сообщение видит только автор",
    "Self only — only the author can see this message",
  ],
  "PF2E.Platform.Chat.Clear": ["Очистить чат", "Clear chat"],
  "PF2E.Platform.Chat.ClearTitle": ["Очистка чата", "Clear Chat"],
  "PF2E.Platform.Chat.ClearQuestion": [
    "Вы уверены, что хотите очистить весь чат?",
    "Are you sure you want to clear the entire chat?",
  ],
  "PF2E.Platform.Chat.ClearGmOnly": [
    "Очистить весь чат (только мастер)",
    "Clear the entire chat (GM only)",
  ],
  "PF2E.Platform.Chat.Send": ["Отправить сообщение", "Send message"],
  "PF2E.Platform.Chat.SendTitle": [
    "Отправить сообщение (Enter)",
    "Send message (Enter)",
  ],
  "PF2E.Platform.Chat.DeleteMessage": [
    "Удалить сообщение",
    "Delete message",
  ],
  "PF2E.Platform.Chat.Pinned": ["Закреплено", "Pinned"],
  "PF2E.Platform.Chat.Unpin": ["Открепить сообщение", "Unpin message"],
  "PF2E.Platform.Chat.MakePrivate": [
    "Сделать приватным",
    "Make private",
  ],
  "PF2E.Platform.Chat.HiddenContent": [
    "Содержимое скрыто настройками видимости",
    "Content hidden by the visibility settings",
  ],
  "PF2E.Platform.Chat.HiddenMessage": [
    "Скрытое сообщение",
    "Hidden message",
  ],
  "PF2E.Platform.Chat.ImageAlt": [
    "Изображение из чата",
    "Chat image",
  ],
  "PF2E.Platform.Chat.CharacterPrefix": ["Персонаж", "Character"],
  "PF2E.Platform.Chat.HiddenResult": [
    "Результат скрыт",
    "Result hidden",
  ],
  "PF2E.Platform.Chat.Expand": ["Развернуть чат", "Expand chat"],
  "PF2E.Platform.Chat.Collapse": ["Свернуть чат", "Collapse chat"],
  "PF2E.Platform.Chat.QuickInput": [
    "Быстрый ввод чата",
    "Quick chat input",
  ],
  "PF2E.Platform.Chat.QuickPlaceholder": [
    "Сообщение… или /r 1d20",
    "Message… or /r 1d20",
  ],
  "PF2E.Platform.Chat.QuickExpand": [
    "Развернуть панель чата",
    "Expand the chat panel",
  ],
  "PF2E.Platform.Chat.RollDice": ["Бросить {formula}", "Roll {formula}"],
  "PF2E.Platform.Chat.Save.Fortitude": ["Стойкость", "Fortitude"],
  "PF2E.Platform.Chat.Save.Reflex": ["Реакция", "Reflex"],
  "PF2E.Platform.Chat.Save.Will": ["Воля", "Will"],
  "PF2E.Platform.Chat.Save.Default": ["Спасбросок", "Saving Throw"],
  "PF2E.Platform.Chat.SaveTitle": [
    'Бросить спасбросок "{save}" для каждого выделенного токена против КС {dc}',
    'Roll a {save} save for each selected token against DC {dc}',
  ],
  "PF2E.Platform.Chat.DamageTitle": [
    "Бросить урон: {formula}",
    "Roll damage: {formula}",
  ],
  "PF2E.Platform.Chat.DamageButton": [
    "Бросить урон: {formula}",
    "Roll damage: {formula}",
  ],
  "PF2E.Platform.Chat.SelectToken": [
    "Выделите хотя бы один токен на сцене, чтобы бросить спасбросок.",
    "Select at least one token on the scene to roll a save.",
  ],
  "PF2E.Platform.Chat.DamageLabel": ["урон", "damage"],
  "PF2E.Platform.Chat.DamageName": ["Урон", "Damage"],
  "PF2E.Platform.Chat.DCShort": ["КС", "DC"],
  "PF2E.Platform.Chat.Dice.Fortune": ["Удача (kh)", "Fortune (kh)"],
  "PF2E.Platform.Chat.Dice.Misfortune": ["Неудача (kl)", "Misfortune (kl)"],
  "PF2E.Platform.Chat.Dice.FortuneTitle": [
    "Удача: бросаются 2d20, учитывается больший результат.",
    "Fortune: roll 2d20 and keep the higher result.",
  ],
  "PF2E.Platform.Chat.Dice.MisfortuneTitle": [
    "Неудача: бросаются 2d20, учитывается меньший результат.",
    "Misfortune: roll 2d20 and keep the lower result.",
  ],
  "PF2E.Platform.Chat.Dice.Kept": ["Учтён", "Kept"],
  "PF2E.Platform.Chat.Dice.Dropped": ["Отброшен", "Dropped"],

  // ------------------------------------------- end of turn (10.3)
  "PF2E.Platform.EndOfTurn.Title": ["Конец хода: {name}", "End of turn: {name}"],
  "PF2E.Platform.EndOfTurn.UnnamedActor": ["Безымянный боец", "Unnamed combatant"],
  "PF2E.Platform.EndOfTurn.Frightened": [
    "Испуг: {previous} → {next}",
    "Frightened: {previous} → {next}",
  ],
  "PF2E.Platform.EndOfTurn.FrightenedRemoved": [
    "Испуг снят (было {previous})",
    "Frightened removed (was {previous})",
  ],
  "PF2E.Platform.EndOfTurn.Persistent": [
    "Продолжительный урон: {formula} {type}",
    "Persistent damage: {formula} {type}",
  ],
  "PF2E.Platform.EndOfTurn.PersistentDamage": [
    "Урон: {amount}",
    "Damage: {amount}",
  ],
  "PF2E.Platform.EndOfTurn.FlatCheck": [
    "Плоская проверка КС {dc}: d20 {roll}",
    "Flat check DC {dc}: d20 {roll}",
  ],
  "PF2E.Platform.EndOfTurn.Recovered": ["Снято", "Recovered"],
  "PF2E.Platform.EndOfTurn.Continues": ["Продолжается", "Continues"],
  "PF2E.Platform.EndOfTurn.Immune": ["Иммунитет", "Immunity"],
  "PF2E.Platform.EndOfTurn.Total": [
    "Всего урона: {amount}",
    "Total damage: {amount}",
  ],
  "PF2E.Platform.FastHealing.Title": [
    "Быстрое исцеление: {name}",
    "Fast Healing: {name}",
  ],
  "PF2E.Platform.FastHealing.RegenerationTitle": [
    "Регенерация: {name}",
    "Regeneration: {name}",
  ],
  "PF2E.Platform.FastHealing.Body": [
    "{name} восстанавливает +{amount} ХП ({previous}/{max}).",
    "{name} restores +{amount} HP ({previous}/{max}).",
  ],

  // ------------------------------------- damage / healing / saves (7.2)
  "PF2E.Platform.Chat.Damage.Full": ["Полный (1x)", "Full (1x)"],
  "PF2E.Platform.Chat.Damage.Half": ["Половина (0.5x)", "Half (0.5x)"],
  "PF2E.Platform.Chat.Damage.Double": ["Двойной (2x)", "Double (2x)"],
  "PF2E.Platform.Chat.Damage.Heal": ["Лечение (+ХП)", "Heal (+HP)"],
  "PF2E.Platform.Chat.Damage.ActionsAria": [
    "Применить урон",
    "Apply damage",
  ],
  "PF2E.Platform.Chat.Damage.Rolled": [
    "Урон {total} · {type}",
    "Damage {total} · {type}",
  ],
  "PF2E.Platform.Chat.Damage.ApplyTitle": [
    "Применить урон «{label}» к выделенным или таргетированным токенам",
    "Apply {label} damage to the selected or targeted tokens",
  ],
  "PF2E.Platform.Chat.Damage.HealTitle": [
    "Вылечить выделенные или таргетированные токены на выпавший урон",
    "Heal the selected or targeted tokens by the rolled amount",
  ],
  "PF2E.Platform.Chat.Damage.Applied": [
    "{name}: -{amount} ХП ({detail})",
    "{name}: -{amount} HP ({detail})",
  ],
  "PF2E.Platform.Chat.Damage.AppliedNoIwr": [
    "{name}: -{amount} ХП",
    "{name}: -{amount} HP",
  ],
  "PF2E.Platform.Chat.Damage.Healed": [
    "{name}: +{amount} ХП",
    "{name}: +{amount} HP",
  ],
  "PF2E.Platform.Chat.Damage.Immune": ["иммунитет", "immunity"],
  "PF2E.Platform.Chat.Damage.Weakness": ["слабость", "weakness"],
  "PF2E.Platform.Chat.Damage.Resistance": ["сопротивление", "resistance"],
  "PF2E.Platform.Chat.Damage.UpdateFailed": [
    "Не удалось изменить хиты цели.",
    "Failed to update the target's hit points.",
  ],
  "PF2E.Platform.Chat.Damage.UnlinkedSkipped": [
    "Пропущено токенов без привязанного актёра: {count}.",
    "{count} token(s) have no linked actor and were skipped.",
  ],
  "PF2E.Platform.Chat.Damage.ShieldBlock": [
    "🛡️ Блок щитом",
    "🛡️ Shield Block",
  ],
  "PF2E.Platform.Chat.Damage.ShieldBlockTitle": [
    "Блок щитом: вычесть Твёрдость и распределить остаток между персонажем и щитом",
    "Shield Block: subtract Hardness and apply the remainder to the actor and shield",
  ],
  "PF2E.Platform.Chat.Damage.ShieldBlockReport": [
    "{name}: Блок щитом (-{hardness} Твёрдость) → -{amount} ХП персонажу и щиту",
    "{name}: Shield Block (-{hardness} Hardness) → -{amount} HP to actor and shield",
  ],
  "PF2E.Platform.Chat.Damage.ShieldBlockBrokenSuffix": [
    "(щит сломан)",
    "(shield broken)",
  ],
  "PF2E.Platform.Chat.Damage.ShieldBlockFailed": [
    "{name}: {reason}",
    "{name}: {reason}",
  ],
  "PF2E.Platform.Chat.Damage.ShieldNoShield": ["Нет щита", "No shield"],
  "PF2E.Platform.Chat.Damage.ShieldNotRaised": [
    "Щит не поднят",
    "Shield is not raised",
  ],
  "PF2E.Platform.Chat.Damage.ShieldBroken": [
    "Щит сломан",
    "Shield is broken",
  ],
  "PF2E.Platform.Chat.Damage.NoPermission": [
    "Нет прав на редактирование",
    "No permission to edit",
  ],
  "PF2E.Platform.Chat.Damage.NoConnection": [
    "Нет соединения с сервером",
    "No server connection",
  ],
  "PF2E.Platform.Chat.Damage.ShieldTarget": ["цель", "target"],
  "PF2E.Platform.Chat.Shield.SelectToken": [
    "Выберите хотя бы один токен на сцене, чтобы использовать «Блок щитом».",
    "Select at least one token on the scene to use Shield Block.",
  ],
  "PF2E.Platform.Chat.Save.Button": [
    "Спасбросок: {save} КС {dc}",
    "Save: {save} DC {dc}",
  ],
  "PF2E.Platform.Chat.Save.CardTitle": [
    "Спасбросок: {save} КС {dc}",
    "Save: {save} DC {dc}",
  ],
  "PF2E.Platform.Chat.Save.Basic": [
    "Базовый спасбросок",
    "Basic save",
  ],
  "PF2E.Platform.Chat.Save.RollTitle": [
    "d20 {d20} {formula} = {total} против КС {dc}",
    "d20 {d20} {formula} = {total} against DC {dc}",
  ],
  "PF2E.Platform.Chat.Save.ScaledDamage": [
    "Урон: {amount}",
    "{amount} damage",
  ],
  "PF2E.Platform.Chat.Save.Apply": ["Применить", "Apply"],
  "PF2E.Platform.Chat.Save.ApplyAll": [
    "Применить ко всем целям",
    "Apply to all targets",
  ],
  "PF2E.Platform.Chat.Save.DegreeAdjusted": ["↑ {reasons}", "↑ {reasons}"],
  "PF2E.Platform.Chat.Save.DegreeAdjustedFallback": [
    "Корректировка",
    "Adjustment",
  ],
  "PF2E.Platform.Chat.Save.DegreeAdjustedTitle": [
    "Правило AdjustDegreeOfSuccess цели изменило степень успеха.",
    "The target's AdjustDegreeOfSuccess rule changed this save.",
  ],
  "PF2E.Platform.Chat.Save.SelectToken": [
    "Выделите хотя бы один токен на сцене, чтобы применить результат спасброска.",
    "Select at least one token on the scene to apply the save result.",
  ],
  "PF2E.Platform.Chat.NoConnection": [
    "Нет соединения с сервером.",
    "No connection to the server.",
  ],
  "PF2E.Platform.Chat.SendFailed": [
    "Не удалось отправить сообщение.",
    "Failed to send the message.",
  ],
  "PF2E.Platform.Chat.ImageOnly": [
    "Можно перетаскивать только изображения PNG или JPEG.",
    "Only PNG or JPEG images can be dropped here.",
  ],
  "PF2E.Platform.Chat.UploadFailed": [
    "Не удалось загрузить изображение.",
    "Failed to upload the image.",
  ],

  // ---------------------------------------------------- attack / targeting
  "PF2E.Platform.Attack.Targets": ["Цели", "Targets"],
  "PF2E.Platform.Attack.UnknownTarget": ["Цель", "Target"],
  "PF2E.Platform.Attack.Outcome.CriticalSuccess": [
    "Крит. успех",
    "Critical Success",
  ],
  "PF2E.Platform.Attack.Outcome.Success": ["Успех", "Success"],
  "PF2E.Platform.Attack.Outcome.Failure": ["Провал", "Failure"],
  "PF2E.Platform.Attack.Outcome.CriticalFailure": [
    "Крит. провал",
    "Critical Failure",
  ],
  "PF2E.Platform.Attack.EffectiveAc": ["КБ {ac}", "AC {ac}"],
  "PF2E.Platform.Attack.EffectiveAcTitle": [
    "Итоговый КБ с учётом состояний цели",
    "Effective Armor Class after the target's conditions",
  ],
  "PF2E.Platform.Attack.FlatCheck": [
    "Плоская проверка DC {dc}",
    "Flat Check DC {dc}",
  ],
  "PF2E.Platform.Attack.FlatCheckPassed": ["пройдена", "passed"],
  "PF2E.Platform.Attack.FlatCheckFailed": ["провалена", "failed"],
  "PF2E.Platform.Attack.FlatCheckPassedTitle": [
    "Плоская проверка пройдена: атака может попасть.",
    "The flat check succeeded: the attack can connect.",
  ],
  "PF2E.Platform.Attack.FlatCheckFailedTitle": [
    "Плоская проверка провалена: атака промахивается.",
    "The flat check failed: the attack misses.",
  ],
  "PF2E.Platform.Attack.HintTarget": [
    "Наведите курсор на токен и нажмите T. Shift+T — добавить/убрать цель, Escape — сбросить.",
    "Hover a token and press T. Shift+T toggles a target, Escape clears them.",
  ],
  "PF2E.Platform.Attack.TargetAdded": ["Цель: {name}", "Targeted: {name}"],
  "PF2E.Platform.Attack.TargetsCleared": [
    "Цели сброшены",
    "Targets cleared",
  ],
  "PF2E.Platform.Attack.TargetUpdateFailed": [
    "Не удалось обновить цели.",
    "Failed to update the targets.",
  ],
  "PF2E.Platform.Attack.Flanking": ["Фланг (-2 КБ)", "Flanked (-2 AC)"],
  "PF2E.Platform.Attack.FlankingTitle": [
    "Союзник находится с противоположной стороны цели: цель получает «Застигнут врасплох» (-2 обстоятельственный штраф к КБ).",
    "An ally is on the opposite side of the target: the target is Off-Guard (-2 circumstance penalty to AC).",
  ],
  "PF2E.Platform.Attack.Cover": [
    "Укрытие (+{bonus} КБ)",
    "Cover (+{bonus} AC)",
  ],
  "PF2E.Platform.Cover.None": ["Без укрытия", "No Cover"],
  "PF2E.Platform.Cover.Lesser": ["Малое укрытие", "Lesser Cover"],
  "PF2E.Platform.Cover.Standard": ["Стандартное укрытие", "Standard Cover"],
  "PF2E.Platform.Cover.Greater": ["Большое укрытие", "Greater Cover"],

  // ------------------------------------------------------- players / HUD
  "PF2E.Platform.Players.Title": ["Игроки", "Players"],
  "PF2E.Platform.Players.Aria": [
    "Подключённые игроки",
    "Connected players",
  ],
  "PF2E.Platform.Players.Waiting": [
    "Ожидание подключения…",
    "Waiting for players…",
  ],
  "PF2E.Platform.Players.RoleGm": ["Ведущий", "Game Master"],
  "PF2E.Platform.Players.RolePlayer": ["Игрок", "Player"],
  "PF2E.Platform.Players.ConfigureHint": [
    "Правый клик: настройка участника",
    "Right-click: configure participant",
  ],
  "PF2E.Platform.Players.Configure": [
    "Настройка участника",
    "Configure participant",
  ],

  // --------------------------------------------------------------- sidebar
  "PF2E.Platform.Sidebar.RightPanel": ["Правая панель", "Right panel"],
  "PF2E.Platform.Sidebar.Navigation": ["Навигация", "Navigation"],
  "PF2E.Platform.Sidebar.Collapse": ["Свернуть панель", "Collapse panel"],
  "PF2E.Platform.Sidebar.Expand": ["Развернуть панель", "Expand panel"],
  "PF2E.Platform.Sidebar.TabChat": ["Чат", "Chat"],
  "PF2E.Platform.Sidebar.TabCombat": ["Столкновения", "Combat"],
  "PF2E.Platform.Sidebar.TabScenes": ["Сцены", "Scenes"],
  "PF2E.Platform.Sidebar.TabActors": ["Актёры", "Actors"],
  "PF2E.Platform.Sidebar.TabItems": ["Предметы", "Items"],
  "PF2E.Platform.Sidebar.TabJournals": ["Журналы", "Journals"],
  "PF2E.Platform.Sidebar.TabLibraries": ["Библиотеки", "Libraries"],
  "PF2E.Platform.Sidebar.TabSettings": ["Настройки", "Settings"],
  "PF2E.Platform.Sidebar.ActorNotSynced": [
    "Актёр ещё не синхронизирован.",
    "Actor is not synchronized yet.",
  ],
  "PF2E.Platform.Sidebar.AccessDenied": ["Нет доступа", "Access denied"],

  // --------------------------------------------------------------- toolbar
  "PF2E.Platform.Toolbar.Aria": ["Панель инструментов", "Toolbar"],
  "PF2E.Platform.Toolbar.Collapsed": [
    "панель инструментов свёрнута",
    "toolbar collapsed",
  ],
  "PF2E.Platform.Toolbar.ChooseTool": [
    "выберите инструмент справа",
    "choose a tool on the right",
  ],
  "PF2E.Platform.Toolbar.NoConnectionRoll": [
    "Нет соединения: бросок {formula} не отправлен",
    "No connection: roll {formula} was not sent",
  ],
  "PF2E.Platform.Toolbar.RollFailed": [
    "Не удалось отправить бросок {formula}",
    "Failed to send roll {formula}",
  ],
  "PF2E.Platform.Toolbar.RollSent": [
    "Бросок {formula} отправлен в чат",
    "Roll {formula} sent to chat",
  ],
  "PF2E.Platform.Toolbar.ClearDrawingsConfirm": [
    "Очистка рисунков: подтвердите действие в диалоге",
    "Clear drawings: confirm the action in the dialog",
  ],
  "PF2E.Platform.Toolbar.ClearWallsConfirm": [
    "Очистка стен: подтвердите действие в диалоге",
    "Clear walls: confirm the action in the dialog",
  ],
  "PF2E.Platform.Toolbar.ClearLightsConfirm": [
    "Очистка света: подтвердите действие в диалоге",
    "Clear lights: confirm the action in the dialog",
  ],
  "PF2E.Platform.Toolbar.FogReset": [
    "Туман войны сброшен: карта снова полностью чёрная",
    "Fog of war reset: the map is fully black again",
  ],
  "PF2E.Platform.Toolbar.GmVision": ["Зрение мастера", "GM Vision"],
  "PF2E.Platform.Toolbar.Enabled": ["включено", "enabled"],
  "PF2E.Platform.Toolbar.Disabled": ["выключено", "disabled"],
  "PF2E.Platform.Toolbar.SceneLighting": [
    "Освещение сцены: {label}",
    "Scene lighting: {label}",
  ],
  "PF2E.Platform.Toolbar.PaletteColor": [
    "Палитра: выбран цвет {color}",
    "Palette: selected color {color}",
  ],
  "PF2E.Platform.Toolbar.DoorLockedHint": [
    "Дверь заперта: игроки не могут открыть её (ПКМ — снять замок)",
    "Door locked: players cannot open it (right-click to unlock)",
  ],
  "PF2E.Platform.Toolbar.DoorHint": [
    "Дверь: ЛКМ — открыть/закрыть, ПКМ — запереть на замок",
    "Door: left-click to open/close, right-click to lock",
  ],
  "PF2E.Platform.Toolbar.DoorLocked": [
    "Дверь заперта на замок: игроки не смогут открыть её",
    "Door locked: players cannot open it",
  ],
  "PF2E.Platform.Toolbar.DoorUnlocked": [
    "Замок двери снят: игроки снова могут открывать дверь",
    "Door unlocked: players can open it again",
  ],
  "PF2E.Platform.Toolbar.DrawingColor": [
    "Цвет рисунков: {color}",
    "Drawing color: {color}",
  ],
  "PF2E.Platform.Toolbar.Currently": ["Сейчас", "Currently"],
  "PF2E.Platform.Toolbar.DiceMatrix": [
    "Матрица бросков кубиков",
    "Dice roll matrix",
  ],
  "PF2E.Platform.Toolbar.Type": ["Тип", "Type"],
  "PF2E.Platform.Toolbar.Count": ["Количество", "Count"],
  "PF2E.Platform.Toolbar.RollOne": ["Бросить 1d{sides}", "Roll 1d{sides}"],
  "PF2E.Platform.Toolbar.RollMany": [
    "Бросить {count}d{sides}",
    "Roll {count}d{sides}",
  ],
  "PF2E.Platform.Toolbar.DrawingColors": ["Цвет рисунков", "Drawing colors"],
  "PF2E.Platform.Toolbar.SwatchTitle": [
    "Цвет обводки/заливки: {color}",
    "Stroke/fill color: {color}",
  ],
  "PF2E.Platform.Toolbar.ChooseColor": [
    "Выбрать цвет {color}",
    "Choose color {color}",
  ],

  // Toolbar categories.
  "PF2E.Platform.Toolbar.Category.Token": ["Токены", "Tokens"],
  "PF2E.Platform.Toolbar.Category.TokenDesc": [
    "Управление токенами: выделение и линейка расстояния.",
    "Token controls: selection and distance measurement.",
  ],
  "PF2E.Platform.Toolbar.Category.Draw": ["Рисование", "Drawing"],
  "PF2E.Platform.Toolbar.Category.DrawDesc": [
    "Рисование на сцене: фигуры, полигоны, текст и палитра.",
    "Draw on the scene: shapes, polygons, text and palette.",
  ],
  "PF2E.Platform.Toolbar.Category.Wall": ["Стены", "Walls"],
  "PF2E.Platform.Toolbar.Category.WallDesc": [
    "Стены и двери: блокировка движения, зрения и слуха; ландшафтные и секретные стены.",
    "Walls and doors: block movement, sight and sound; terrain and secret walls.",
  ],
  "PF2E.Platform.Toolbar.Category.Template": ["Шаблоны", "Templates"],
  "PF2E.Platform.Toolbar.Category.TemplateDesc": [
    "Шаблоны областей: взрыв, эманация, конус и линия по сетке PF2e (5-10-5).",
    "Measured area templates: burst, emanation, cone and line on the PF2e 5-10-5 grid.",
  ],
  "PF2E.Platform.Toolbar.Category.Light": ["Освещение", "Lighting"],
  "PF2E.Platform.Toolbar.Category.LightDesc": [
    "Освещение: источники света, уровень тьмы сцены и зрение мастера.",
    "Lighting: light sources, scene darkness and GM vision.",
  ],
  "PF2E.Platform.Toolbar.Category.Surface": ["Поверхности", "Surfaces"],
  "PF2E.Platform.Toolbar.Category.SurfaceDesc": [
    "Поверхности и местность: труднопроходимая, очень труднопроходимая и опасная местность с уроном.",
    "Terrain and hazard surfaces: difficult ground, greater difficult ground and damaging effects.",
  ],
  "PF2E.Platform.Toolbar.Category.Dice": ["Кубики", "Dice"],
  "PF2E.Platform.Toolbar.Category.DiceDesc": [
    "Матрица бросков: выберите тип кубика слева и количество справа.",
    "Dice matrix: choose a die type on the left and a count on the right.",
  ],

  // Toolbar tools.
  "PF2E.Platform.Toolbar.Tool.SelectTokens": ["Выбор токенов", "Select Tokens"],
  "PF2E.Platform.Toolbar.Tool.SelectTokensDesc": [
    "Выделение токена кликом или рамкой.",
    "Select a token with a click or a selection box.",
  ],
  "PF2E.Platform.Toolbar.Tool.Ruler": [
    "Измерение расстояния",
    "Measure Distance",
  ],
  "PF2E.Platform.Toolbar.Tool.RulerDesc": [
    "Линейка замера дистанции по сетке PF2e (правило 5-10-5 футов).",
    "Measure distance on the PF2e grid (5-10-5 feet rule).",
  ],
  "PF2E.Platform.Toolbar.Tool.SelectDrawings": [
    "Выбор рисунков",
    "Select Drawings",
  ],
  "PF2E.Platform.Toolbar.Tool.SelectDrawingsDesc": [
    "Выбор готовых объектов рисования.",
    "Select existing drawing objects.",
  ],
  "PF2E.Platform.Toolbar.Tool.Rect": ["Прямоугольник", "Rectangle"],
  "PF2E.Platform.Toolbar.Tool.RectDesc": [
    "Рисование прямоугольников.",
    "Draw rectangles.",
  ],
  "PF2E.Platform.Toolbar.Tool.Ellipse": ["Окружность", "Ellipse"],
  "PF2E.Platform.Toolbar.Tool.EllipseDesc": [
    "Рисование эллипсов и кругов.",
    "Draw ellipses and circles.",
  ],
  "PF2E.Platform.Toolbar.Tool.Polygon": ["Полигон", "Polygon"],
  "PF2E.Platform.Toolbar.Tool.PolygonDesc": [
    "ЛКМ+тянуть — начать полигон, клики добавляют вершины, двойной клик завершает.",
    "Drag with the left button to start a polygon, click to add vertices, double-click to finish.",
  ],
  "PF2E.Platform.Toolbar.Tool.Freehand": [
    "Свободное рисование",
    "Freehand",
  ],
  "PF2E.Platform.Toolbar.Tool.FreehandDesc": [
    "Рисование от руки с зажатой ЛКМ.",
    "Draw by hand while holding the left mouse button.",
  ],
  "PF2E.Platform.Toolbar.Tool.Text": ["Текст", "Text"],
  "PF2E.Platform.Toolbar.Tool.TextDesc": [
    "Создание текстовых блоков.",
    "Create text blocks.",
  ],
  "PF2E.Platform.Toolbar.Tool.Palette": ["Палитра", "Palette"],
  "PF2E.Platform.Toolbar.Tool.PaletteDesc": [
    "Выбор цвета обводки и заливки для новых рисунков. Клик открывает палитру.",
    "Choose stroke and fill colors for new drawings. Click to open the palette.",
  ],
  "PF2E.Platform.Toolbar.Tool.ClearDrawings": [
    "Очистить рисунки",
    "Clear Drawings",
  ],
  "PF2E.Platform.Toolbar.Tool.ClearDrawingsDesc": [
    "Удаление всех рисунков текущей сцены.",
    "Delete all drawings on the current scene.",
  ],
  "PF2E.Platform.Toolbar.Tool.SelectWalls": ["Выбор стен", "Select Walls"],
  "PF2E.Platform.Toolbar.Tool.SelectWallsDesc": [
    "Выделение и редактирование отрезков стен.",
    "Select and edit wall segments.",
  ],
  "PF2E.Platform.Toolbar.Tool.NormalWall": ["Обычная стена", "Normal Wall"],
  "PF2E.Platform.Toolbar.Tool.NormalWallDesc": [
    "Блокирует: движение, зрение, слух.",
    "Blocks: movement, sight, sound.",
  ],
  "PF2E.Platform.Toolbar.Tool.TerrainWall": [
    "Ландшафтная стена",
    "Terrain Wall",
  ],
  "PF2E.Platform.Toolbar.Tool.TerrainWallDesc": [
    "Блокирует: Зрение после второй стены, движение, слух. Позволяет видеть то, что находится внутри первой стены.",
    "Blocks: sight after the second wall, movement, sound. Lets you see what lies inside the first wall.",
  ],
  "PF2E.Platform.Toolbar.Tool.InvisibleWall": [
    "Невидимая стена",
    "Invisible Wall",
  ],
  "PF2E.Platform.Toolbar.Tool.InvisibleWallDesc": [
    "Блокирует только движение, пропускает зрение и слух.",
    "Blocks movement only; sight and sound pass through.",
  ],
  "PF2E.Platform.Toolbar.Tool.EtherealWall": [
    "Бесплотная стена",
    "Ethereal Wall",
  ],
  "PF2E.Platform.Toolbar.Tool.EtherealWallDesc": [
    "Блокирует зрение и слух, но пропускает сквозь себя движение.",
    "Blocks sight and sound but lets movement pass through.",
  ],
  "PF2E.Platform.Toolbar.Tool.Door": ["Дверь", "Door"],
  "PF2E.Platform.Toolbar.Tool.DoorDesc": [
    "ЛКМ — открыть/закрыть, ПКМ — запереть на замок (блокирует открытие игроками).",
    "Left-click to open/close, right-click to lock (blocks players from opening).",
  ],
  "PF2E.Platform.Toolbar.Tool.SecretDoor": ["Скрытая дверь", "Secret Door"],
  "PF2E.Platform.Toolbar.Tool.SecretDoorDesc": [
    "Невидима для игроков. Блокирует движение, зрение и слух; мастер может открыть.",
    "Invisible to players. Blocks movement, sight and sound; the GM can open it.",
  ],
  "PF2E.Platform.Toolbar.Tool.ClearWalls": [
    "Удалить все стены",
    "Delete All Walls",
  ],
  "PF2E.Platform.Toolbar.Tool.ClearWallsDesc": [
    "Полная очистка стен на текущем слое сцены.",
    "Remove every wall on the current scene layer.",
  ],
  "PF2E.Platform.Toolbar.Tool.SelectSurfaces": [
    "Выбор поверхностей",
    "Select Surfaces",
  ],
  "PF2E.Platform.Toolbar.Tool.SelectSurfacesDesc": [
    "Выделение поверхности. Двойной клик по опасной зоне открывает диалог урона.",
    "Select a surface. Double-click a hazardous zone to set its damage formula and type.",
  ],
  "PF2E.Platform.Toolbar.Tool.DifficultSurface": [
    "Труднопроходимая местность",
    "Difficult Terrain",
  ],
  "PF2E.Platform.Toolbar.Tool.DifficultSurfaceDesc": [
    "Протяните жёлтую зону по клеткам: движение через неё стоит вдвое дороже.",
    "Drag a grid-aligned yellow zone: moving through it costs twice as much.",
  ],
  "PF2E.Platform.Toolbar.Tool.GreaterSurface": [
    "Очень труднопроходимая местность",
    "Greater Difficult Terrain",
  ],
  "PF2E.Platform.Toolbar.Tool.GreaterSurfaceDesc": [
    "Протяните оранжевую зону по клеткам: движение через неё стоит втрое дороже.",
    "Drag a grid-aligned orange zone: moving through it costs three times as much.",
  ],
  "PF2E.Platform.Toolbar.Tool.HazardousSurface": [
    "Опасная местность",
    "Hazardous Terrain",
  ],
  "PF2E.Platform.Toolbar.Tool.HazardousSurfaceDesc": [
    "Протяните красную зону урона. Двойной клик задаёт формулу и тип урона.",
    "Drag a red damaging zone. Double-click it to set the damage formula and type.",
  ],
  "PF2E.Platform.Toolbar.Tool.SurfaceDamageType": [
    "Тип урона",
    "Damage Type",
  ],
  "PF2E.Platform.Toolbar.Tool.SurfaceDamageTypeDesc": [
    "Выбор типа урона для новых опасных поверхностей.",
    "Choose the damage type applied to newly drawn hazardous surfaces.",
  ],
  "PF2E.Platform.Toolbar.Tool.ClearSurfaces": [
    "Очистить поверхности",
    "Clear Surfaces",
  ],
  "PF2E.Platform.Toolbar.Tool.ClearSurfacesDesc": [
    "Удаление всех поверхностей текущей сцены.",
    "Delete every surface on the current scene.",
  ],
  "PF2E.Platform.Toolbar.ClearSurfacesConfirm": [
    "Очистить поверхности: подтвердите действие в диалоге",
    "Clear surfaces: confirm the action in the dialog",
  ],
  "PF2E.Platform.Toolbar.SurfaceDamageSelected": [
    "Тип урона опасной местности: {type}",
    "Hazard damage type: {type}",
  ],
  "PF2E.Platform.Toolbar.SurfaceDamageTypes": [
    "Типы урона поверхностей",
    "Surface damage types",
  ],
  "PF2E.Platform.Toolbar.Tool.SelectTemplates": [
    "Выбор шаблонов",
    "Select Templates",
  ],
  "PF2E.Platform.Toolbar.Tool.SelectTemplatesDesc": [
    "Выделение шаблона кликом, перетаскивание для перемещения, Delete — удаление.",
    "Select a template with a click, drag it to move it, Delete removes it.",
  ],
  "PF2E.Platform.Toolbar.Tool.BurstTemplate": ["Взрыв", "Burst"],
  "PF2E.Platform.Toolbar.Tool.BurstTemplateDesc": [
    "Клик по пересечению сетки ставит взрыв (дистанция PF2e 5-10-5).",
    "Click a grid intersection to place a burst (5-10-5 PF2e distance).",
  ],
  "PF2E.Platform.Toolbar.Tool.EmanationTemplate": ["Эманация", "Emanation"],
  "PF2E.Platform.Toolbar.Tool.EmanationTemplateDesc": [
    "Клик по токену или клетке: эманация строится от границ footprint'а токена.",
    "Click a token or a cell: the emanation starts at the token footprint edge.",
  ],
  "PF2E.Platform.Toolbar.Tool.ConeTemplate": ["Конус (90°)", "Cone (90°)"],
  "PF2E.Platform.Toolbar.Tool.ConeTemplateDesc": [
    "Клик по пересечению сетки, затем движение мышью поворачивает конус 90° с шагом 15°.",
    "Click a grid intersection, then move the mouse to rotate the 90° cone in 15° steps.",
  ],
  "PF2E.Platform.Toolbar.Tool.LineTemplate": [
    "Линия (5 фт.)",
    "Line (5 ft wide)",
  ],
  "PF2E.Platform.Toolbar.Tool.LineTemplateDesc": [
    "Клик по центру клетки, затем движение мышью задаёт линию шириной 5 фт. с шагом 15°.",
    "Click a cell centre, then move the mouse to aim a 5-ft-wide line in 15° steps.",
  ],
  "PF2E.Platform.Toolbar.Tool.TemplateDistance": [
    "Дистанция шаблона",
    "Template Distance",
  ],
  "PF2E.Platform.Toolbar.Tool.TemplateDistanceDesc": [
    "Выбор радиуса или длины следующего шаблона: 15, 20, 30 или 60 фт.",
    "Choose the radius or length of the next template: 15, 20, 30 or 60 ft.",
  ],
  "PF2E.Platform.Toolbar.Tool.ClearTemplates": [
    "Очистить шаблоны",
    "Clear Templates",
  ],
  "PF2E.Platform.Toolbar.Tool.ClearTemplatesDesc": [
    "Удаление всех шаблонов текущей сцены.",
    "Delete every template on the current scene.",
  ],
  "PF2E.Platform.Toolbar.ClearTemplatesConfirm": [
    "Очистить шаблоны: подтвердите действие в диалоге",
    "Clear templates: confirm the action in the dialog",
  ],
  "PF2E.Platform.Toolbar.TemplateSelected": [
    "{shape}: {distance} фт.",
    "{shape}: {distance} ft.",
  ],
  "PF2E.Platform.Toolbar.TemplateDistanceSelected": [
    "Дистанция шаблона: {distance} фт.",
    "Template distance: {distance} ft.",
  ],
  "PF2E.Platform.Toolbar.TemplateDistances": [
    "Дистанции шаблонов",
    "Template distances",
  ],
  "PF2E.Platform.Toolbar.TemplateDistanceOption": [
    "{distance} фт.",
    "{distance} ft.",
  ],
  "PF2E.Platform.Template.Burst": ["Взрыв", "Burst"],
  "PF2E.Platform.Template.Emanation": ["Эманация", "Emanation"],
  "PF2E.Platform.Template.Cone": ["Конус", "Cone"],
  "PF2E.Platform.Template.Line": ["Линия", "Line"],
  "PF2E.Platform.Template.Feet": ["фт.", "ft."],
  "PF2E.Platform.Template.ReadyToast": [
    "Шаблон готов — кликните на карту для размещения.",
    "Template ready — click the map to place it.",
  ],
  "PF2E.Platform.Toolbar.Tool.SelectLights": [
    "Выбор источников",
    "Select Lights",
  ],
  "PF2E.Platform.Toolbar.Tool.SelectLightsDesc": [
    "Выделение источников света.",
    "Select light sources.",
  ],
  "PF2E.Platform.Toolbar.Tool.CreateLight": [
    "Создать источник света",
    "Create Light",
  ],
  "PF2E.Platform.Toolbar.Tool.CreateLightDesc": [
    "Размещение источника света. Двойной клик открывает настройку радиусов тусклого и яркого света PF2e.",
    "Place a light source. Double-click to configure PF2e dim and bright light radii.",
  ],
  "PF2E.Platform.Toolbar.Tool.SceneDarkness": [
    "Темнота сцены",
    "Scene Darkness",
  ],
  "PF2E.Platform.Toolbar.Tool.SceneDarknessDesc": [
    "Переключение глобального уровня освещения сцены: светлая / тусклая / тьма.",
    "Cycle the scene's global lighting: bright / dim / dark.",
  ],
  "PF2E.Platform.Toolbar.Tool.GmVisionDesc": [
    "Мастер без выделенного токена видит карту целиком автоматически. Тумблер дополнительно раскрывает всех токенов вне LOS выбранного персонажа.",
    "The GM without a selected token sees the whole map automatically. This toggle also reveals every token outside the selected character's line of sight.",
  ],
  "PF2E.Platform.Toolbar.Tool.ResetFog": [
    "Сброс тумана войны",
    "Reset Fog of War",
  ],
  "PF2E.Platform.Toolbar.Tool.ResetFogDesc": [
    "Полностью очищает исследованные области тумана войны на текущей сцене и синхронизирует сброс со всеми участниками.",
    "Completely clears explored fog-of-war areas on the current scene and synchronizes the reset with every participant.",
  ],
  "PF2E.Platform.Toolbar.Tool.DeleteLights": [
    "Удалить свет",
    "Delete Lights",
  ],
  "PF2E.Platform.Toolbar.Tool.DeleteLightsDesc": [
    "Удаление всех источников света на сцене.",
    "Delete every light source on the scene.",
  ],
  "PF2E.Platform.Toolbar.Tool.RollDice": ["Бросок кубиков", "Roll Dice"],
  "PF2E.Platform.Toolbar.Tool.RollDiceDesc": [
    "Клик по типу бросает один кубик, клик по количеству — NdX (2–8).",
    "Click a die type to roll one die, click a count to roll NdX (2–8).",
  ],
  "PF2E.Platform.Toolbar.Darkness.Light": ["светлая", "bright"],
  "PF2E.Platform.Toolbar.Darkness.Dim": ["тусклая", "dim"],
  "PF2E.Platform.Toolbar.Darkness.Dark": ["тьма", "dark"],

  // ---------------------------------------------------------- hotbar / macros
  "PF2E.Platform.Hotbar.Aria": ["Хотбар макросов", "Macro hotbar"],
  "PF2E.Platform.Hotbar.EmptySlotTitle": [
    "Слот {slot} — нажмите, чтобы создать скрипт-макрос",
    "Slot {slot} — click to create a script macro",
  ],
  "PF2E.Platform.Hotbar.FilledTitle": [
    "{name} — ЛКМ: выполнить, ПКМ: меню",
    "{name} — left-click to run, right-click for the menu",
  ],
  "PF2E.Platform.Hotbar.ActiveTurnSuffix": [
    " · ход этого актёра",
    " · this actor's turn",
  ],
  "PF2E.Platform.Hotbar.EmptySlotAria": [
    "Пустой слот {slot}",
    "Empty slot {slot}",
  ],
  "PF2E.Platform.Hotbar.MacroSlotAria": [
    "Макрос {name} на слоте {slot}",
    "Macro {name} on slot {slot}",
  ],
  "PF2E.Platform.Hotbar.Pinned": [
    "Макрос «{name}» закреплён на слоте {slot}.",
    "Macro “{name}” pinned to slot {slot}.",
  ],
  "PF2E.Platform.Hotbar.RunFailed": [
    "Не удалось выполнить макрос.",
    "Failed to run the macro.",
  ],
  "PF2E.Platform.Hotbar.EditScript": [
    "Редактировать скрипт",
    "Edit Script",
  ],
  "PF2E.Platform.Hotbar.ClearSlot": ["Очистить слот", "Clear Slot"],
  "PF2E.Platform.Hotbar.ContextMenu": [
    "Меню слота {slot}",
    "Slot {slot} menu",
  ],

  // -------------------------------------------------------- basic actions (BAM)
  "PF2E.Platform.BasicActions.Title": ["Действия ({name})", "Actions ({name})"],
  "PF2E.Platform.BasicActions.HotbarButton": [
    "Базовые действия",
    "Basic Actions",
  ],
  "PF2E.Platform.BasicActions.HotbarTooltip": [
    "Макросы базовых действий",
    "Basic action macros",
  ],
  "PF2E.Platform.BasicActions.NoToken": [
    "Выберите токен на карте",
    "Select a token on the map",
  ],
  "PF2E.Platform.BasicActions.NoActor": ["Без актёра", "No actor"],
  "PF2E.Platform.BasicActions.SendFailed": [
    "Не удалось отправить действие в чат.",
    "Failed to send the action to chat.",
  ],
  "PF2E.Platform.BasicActions.UpdateFailed": [
    "Не удалось обновить состояние актёра.",
    "Failed to update the actor state.",
  ],
  "PF2E.Platform.BasicActions.TabsAria": [
    "Категории базовых действий",
    "Basic action categories",
  ],
  "PF2E.Platform.BasicActions.Tab.Encounter": [
    "Столкновение",
    "Encounter",
  ],
  "PF2E.Platform.BasicActions.Tab.Exploration": [
    "Исследование",
    "Exploration",
  ],
  "PF2E.Platform.BasicActions.Tab.Downtime": [
    "Свободное время",
    "Downtime",
  ],
  "PF2E.Platform.BasicActions.MAP": [
    "Штраф множественной атаки",
    "Multiple attack penalty",
  ],
  "PF2E.Platform.BasicActions.MapTitle": [
    "MAP {penalty}: модификатор {modifier}",
    "MAP {penalty}: modifier {modifier}",
  ],
  "PF2E.Platform.BasicActions.FixedDc": [
    "КС проверки",
    "Check DC",
  ],
  "PF2E.Platform.BasicActions.RollFixedDc": [
    "Бросок против КС {dc}",
    "Roll against DC {dc}",
  ],
  "PF2E.Platform.BasicActions.RollAgainst": [
    "{name} против {dc} цели (T)",
    "{name} against the target's {dc} (T)",
  ],
  "PF2E.Platform.BasicActions.Hint": [
    "Модификаторы берутся с выделенного токена, КС защиты — с целей (T). Секретные проверки уходят слепым броском.",
    "Modifiers come from the selected token; defence DCs come from the T targets. Secret checks are sent as blind rolls.",
  ],
  "PF2E.Platform.BasicActions.DC.Fortitude": ["КС Стойкости", "Fortitude DC"],
  "PF2E.Platform.BasicActions.DC.Reflex": ["КС Реакции", "Reflex DC"],
  "PF2E.Platform.BasicActions.DC.Will": ["КС Воли", "Will DC"],
  "PF2E.Platform.BasicActions.DC.Perception": [
    "КС Восприятия",
    "Perception DC",
  ],
  "PF2E.Platform.BasicActions.DC.Deception": ["КС Обмана", "Deception DC"],
  "PF2E.Platform.BasicActions.DC.Generic": ["КС", "DC"],
  "PF2E.Platform.BasicActions.DcValue": ["{label} {dc}", "{label} {dc}"],
  "PF2E.Platform.BasicActions.CheckTitle": [
    "Проверка действия",
    "Action Check",
  ],
  "PF2E.Platform.BasicActions.Check": ["Проверка", "Check"],
  "PF2E.Platform.BasicActions.Usage": [
    "Базовое действие использовано.",
    "Basic action used.",
  ],
  "PF2E.Platform.BasicActions.ShieldRaised": [
    "Щит поднят",
    "Shield Raised",
  ],

  // ------------------------------------------------------------ macro editor
  "PF2E.Platform.Macro.EditorTitle": ["Редактор макроса", "Macro Editor"],
  "PF2E.Platform.Macro.Slot": ["Слот", "Slot"],
  "PF2E.Platform.Macro.NameLabel": ["Название", "Name"],
  "PF2E.Platform.Macro.NamePlaceholder": [
    "Например, «Ночное освещение»",
    "e.g. “Night Darkness”",
  ],
  "PF2E.Platform.Macro.IconLabel": ["Иконка", "Icon"],
  "PF2E.Platform.Macro.IconPlaceholder": [
    "Эмодзи или путь к иконке (⚡)",
    "Emoji or icon path (⚡)",
  ],
  "PF2E.Platform.Macro.Presets": ["Быстрые пресеты", "Quick presets"],
  "PF2E.Platform.Macro.Preset.HealParty": [
    "Вылечить всю партию",
    "Heal Full Party",
  ],
  "PF2E.Platform.Macro.Preset.NightLight": [
    "Ночное освещение",
    "Toggle Night Darkness",
  ],
  "PF2E.Platform.Macro.Preset.SecretPerception": [
    "Тайное Восприятие партии",
    "Secret Party Perception",
  ],
  "PF2E.Platform.Macro.CodeLabel": ["Код JavaScript", "JavaScript code"],
  "PF2E.Platform.Macro.CodePlaceholder": [
    "api.toast('Привет, стол!');",
    "api.toast('Hello, table!');",
  ],
  "PF2E.Platform.Macro.Cheatsheet": ["Доступный API", "Available API"],
  "PF2E.Platform.Macro.CheatsheetText": [
    "api.chat(текст, { visibility })\napi.roll(формула, подпись, { visibility })\napi.toast(сообщение)\napi.tokens.selected() / api.tokens.targeted() / api.tokens.all()\napi.actors.list() / api.actors.get(id) / api.actors.setHp(id, hp)\napi.scene.getDarkness() / api.scene.setDarkness('light' | 'dim' | 'dark')",
    "api.chat(text, { visibility })\napi.roll(formula, label, { visibility })\napi.toast(message)\napi.tokens.selected() / api.tokens.targeted() / api.tokens.all()\napi.actors.list() / api.actors.get(id) / api.actors.setHp(id, hp)\napi.scene.getDarkness() / api.scene.setDarkness('light' | 'dim' | 'dark')",
  ],
  "PF2E.Platform.Macro.Run": ["▶ Выполнить", "▶ Run"],
  "PF2E.Platform.Macro.Save": ["Сохранить", "Save"],
  "PF2E.Platform.Macro.Delete": ["Удалить макрос", "Delete Macro"],
  "PF2E.Platform.Macro.Close": [
    "Закрыть редактор макроса",
    "Close the macro editor",
  ],
  "PF2E.Platform.Macro.ScriptBadge": ["Скрипт", "Script"],
  "PF2E.Platform.Macro.EmptyCode": [
    "Введите код макроса.",
    "Enter the macro code.",
  ],
  "PF2E.Platform.Macro.EmptyName": [
    "Введите название макроса.",
    "Enter the macro name.",
  ],
  "PF2E.Platform.Macro.RunSuccess": [
    "Скрипт выполнен без ошибок.",
    "The script ran without errors.",
  ],
  "PF2E.Platform.Macro.RunFailed": ["Ошибка: {error}", "Error: {error}"],
  "PF2E.Platform.Macro.ConfirmDelete": [
    "Удалить макрос «{name}» из слота {slot}?",
    "Remove the macro “{name}” from slot {slot}?",
  ],
  "PF2E.Platform.Macro.DefaultName": ["Скрипт-макрос", "Script Macro"],
  "PF2E.Platform.Macro.DefaultIcon": ["⚡", "⚡"],

  // ----------------------------------------------------------- token HUD (8.3)
  "PF2E.Platform.Token.HudAria": ["Панель токена", "Token HUD"],
  "PF2E.Platform.Token.Elevation": [
    "Высота полёта (фт.)",
    "Elevation (ft.)",
  ],
  "PF2E.Platform.Token.ElevationShort": ["Высота", "Elevation"],
  "PF2E.Platform.Token.ElevationAria": [
    "Высота полёта в футах",
    "Elevation in feet",
  ],
  "PF2E.Platform.Token.ElevationDecrease": [
    "Уменьшить высоту на 5 фт.",
    "Decrease elevation by 5 ft.",
  ],
  "PF2E.Platform.Token.ElevationIncrease": [
    "Увеличить высоту на 5 фт.",
    "Increase elevation by 5 ft.",
  ],
  "PF2E.Platform.Token.ElevationUpdateFailed": [
    "Не удалось изменить высоту.",
    "Failed to change the elevation.",
  ],
  "PF2E.Platform.Token.Feet": ["фт.", "ft."],
  "PF2E.Platform.Token.ToggleVisibility": [
    "Скрыть от игроков",
    "Toggle Visibility",
  ],
  "PF2E.Platform.Token.ShowToPlayers": [
    "Показать игрокам",
    "Show to players",
  ],
  "PF2E.Platform.Token.HiddenAria": [
    "Токен скрыт от игроков",
    "Token is hidden from players",
  ],
  "PF2E.Platform.Token.VisibleAria": [
    "Токен виден игрокам",
    "Token is visible to players",
  ],
  "PF2E.Platform.Token.VisibilityUpdateFailed": [
    "Не удалось изменить видимость токена.",
    "Failed to change the token visibility.",
  ],
  "PF2E.Platform.Token.PersistentPromptTitle": [
    "Продолжительный урон",
    "Persistent Damage",
  ],
  "PF2E.Platform.Token.PersistentPromptMessage": [
    "Формула и тип урона (например: 1d6 fire)",
    "Formula and damage type (e.g. 1d6 fire)",
  ],
  "PF2E.Platform.Token.Effects.Title": [
    "Активные эффекты",
    "Active Effects",
  ],
  "PF2E.Platform.Token.Effects.Aria": [
    "Активные эффекты выделенного токена",
    "Active effects of the selected token",
  ],
  "PF2E.Platform.Token.Effects.Hint": [
    "ЛКМ: +1 стадия · ПКМ: -1 / снять",
    "LMB: +1 stage · RMB: -1 / remove",
  ],
  "PF2E.Platform.Token.Effects.NoPermission": [
    "Нет прав на изменение эффектов",
    "No permission to edit effects",
  ],
  "PF2E.Platform.Effect.RemoveHint": [
    "ПКМ: снять",
    "RMB: remove",
  ],
  "PF2E.Platform.Token.Effects.SaveFailed": [
    "Не удалось изменить эффекты.",
    "Failed to update the effects.",
  ],
  "PF2E.Platform.Token.Effects.Aura": ["Аура", "Aura"],

  // ----------------------------------------------------------- token vision
  "PF2E.Platform.Vision.Darkvision": ["Ночное зрение", "Darkvision"],
  "PF2E.Platform.Vision.LowLightVision": [
    "Сумеречное зрение",
    "Low-Light Vision",
  ],
  "PF2E.Platform.Vision.Normal": ["Обычное зрение", "Normal Vision"],
  "PF2E.Platform.Vision.Blinded": ["Слепота", "Blinded"],
  "PF2E.Platform.Vision.Mode": ["Режим обзора", "Vision Mode"],
  "PF2E.Platform.Vision.GMAll": [
    "Мастер: вся сцена",
    "GM: whole scene",
  ],
  "PF2E.Platform.Vision.GMPreview": [
    "Предпросмотр обзора токена",
    "Token vision preview",
  ],
  "PF2E.Platform.Vision.PlayerParty": [
    "Обзор доступных токенов",
    "Owned token vision",
  ],
  "PF2E.Platform.Vision.DimConcealed": [
    "Тусклый свет: скрыт (Concealed)",
    "Dim light: concealed",
  ],
  "PF2E.Platform.Vision.Darkness": [
    "Тьма: требуется ночное зрение",
    "Darkness: darkvision required",
  ],
  "PF2E.Platform.Vision.Explored": ["Исследовано", "Explored"],
  "PF2E.Platform.Vision.Unexplored": ["Не исследовано", "Unexplored"],

  // ---------------------------------------------------------- text enricher
  "PF2E.Platform.Enricher.Check": ["Проверка", "Check"],
  "PF2E.Platform.Enricher.Save": ["Спасбросок", "Saving Throw"],
  "PF2E.Platform.Enricher.BasicSave": ["Базовый спасбросок", "Basic Save"],
  "PF2E.Platform.Enricher.DC": ["КС", "DC"],
  "PF2E.Platform.Enricher.Untyped": ["без типа", "untyped"],
  "PF2E.Platform.Enricher.CheckTitle": [
    "Бросить проверку: {label}",
    "Roll check: {label}",
  ],
  "PF2E.Platform.Enricher.DamageTitle": [
    "Бросить урон: {label}",
    "Roll damage: {label}",
  ],
  "PF2E.Platform.Enricher.UuidTitle": [
    "Открыть: {name}",
    "Open: {name}",
  ],
  "PF2E.Platform.Enricher.UuidNotFound": [
    "Не удалось найти «{name}» в компендиуме.",
    'Could not find "{name}" in the compendium.',
  ],
  "PF2E.Platform.Enricher.NoConnection": [
    "Нет соединения с сервером.",
    "No connection to the server.",
  ],
  "PF2E.Platform.Enricher.SendFailed": [
    "Не удалось отправить бросок в чат.",
    "Failed to send the roll to chat.",
  ],
  "PF2E.Platform.Enricher.Unnamed": ["Актёр", "Actor"],
  "PF2E.Platform.Enricher.Preview": ["Предпросмотр", "Preview"],
  "PF2E.Platform.Enricher.TemplateTitle": [
    "Разместить шаблон: {label}",
    "Place template: {label}",
  ],

  // ------------------------------------------------------------- combat
  "PF2E.Platform.Combat.Title": ["Столкновения", "Combat"],
  "PF2E.Platform.Combat.Round": ["Раунд", "Round"],
  "PF2E.Platform.Combat.NoEncounter": [
    "Активного столкновения нет. Создайте бой, чтобы бросить инициативу и отслеживать ходы.",
    "There is no active encounter. Create one to roll initiative and track turns.",
  ],
  "PF2E.Platform.Combat.Create": ["+ Создать бой", "+ Create Encounter"],
  "PF2E.Platform.Combat.Running": [
    "Столкновение идёт",
    "Encounter in progress",
  ],
  "PF2E.Platform.Combat.Finished": [
    "Столкновение завершено",
    "Encounter finished",
  ],
  "PF2E.Platform.Combat.Rolling": [
    "Инициатива не брошена",
    "Initiative not rolled",
  ],
  "PF2E.Platform.Combat.Participants": ["участн.", "combatants"],
  "PF2E.Platform.Combat.Empty": [
    "В столкновении пока нет бойцов.",
    "No combatants in this encounter yet.",
  ],
  "PF2E.Platform.Combat.Party": ["Группа", "Party"],
  "PF2E.Platform.Combat.Enemy": ["Противник", "Enemy"],
  "PF2E.Platform.Combat.Turn": ["Ход", "Turn"],
  "PF2E.Platform.Combat.Start": [
    "Начать столкновение",
    "Start Encounter",
  ],
  "PF2E.Platform.Combat.StartGmOnly": [
    "Начать столкновение может только мастер",
    "Only the GM can start the encounter",
  ],
  "PF2E.Platform.Combat.Previous": ["◀ Предыдущий", "◀ Previous"],
  "PF2E.Platform.Combat.Finish": ["■ Завершить", "■ Finish"],
  "PF2E.Platform.Combat.Next": ["Следующий ▶", "Next ▶"],
  "PF2E.Platform.Combat.NextRound": ["Следующий раунд", "Next Round"],
  "PF2E.Platform.Combat.ErrorNoConnection": [
    "Нет соединения с сервером.",
    "No connection to the server.",
  ],
  "PF2E.Platform.Combat.ErrorAction": [
    "Не удалось выполнить действие.",
    "Failed to perform the action.",
  ],
  "PF2E.Platform.Combat.ErrorCreate": [
    "Не удалось создать бой.",
    "Failed to create the encounter.",
  ],
  "PF2E.Platform.Combat.ErrorPermission": [
    "Недостаточно прав.",
    "Insufficient permissions.",
  ],
  "PF2E.Platform.Combat.ErrorNoCombatants": [
    "Нет бойцов для броска инициативы.",
    "No combatants to roll initiative for.",
  ],
  "PF2E.Platform.Combat.ErrorNotYourTurn": [
    "Сейчас не ваш ход.",
    "It is not your turn.",
  ],
  "PF2E.Platform.Combat.ErrorInvalidTarget": [
    "Нужна корректная цель.",
    "A valid target is required.",
  ],

  // ----------------------------------------------------------- compendium
  "PF2E.Platform.Compendium.WindowTitle": [
    "Compendium Browser",
    "Compendium Browser",
  ],
  "PF2E.Platform.Compendium.CloseEsc": ["Закрыть (Esc)", "Close (Esc)"],
  "PF2E.Platform.Compendium.CloseBrowser": [
    "Закрыть Compendium Browser",
    "Close Compendium Browser",
  ],
  "PF2E.Platform.Compendium.FiltersAria": [
    "Фильтры компендиума",
    "Compendium filters",
  ],
  "PF2E.Platform.Compendium.Search": ["Поиск", "Search"],
  "PF2E.Platform.Compendium.SearchPlaceholder": ["Искать…", "Search…"],
  "PF2E.Platform.Compendium.SearchAria": [
    "Поиск в компендиуме",
    "Search the compendium",
  ],
  "PF2E.Platform.Compendium.Levels": ["Уровни", "Levels"],
  "PF2E.Platform.Compendium.From": ["От", "From"],
  "PF2E.Platform.Compendium.To": ["До", "To"],
  "PF2E.Platform.Compendium.LevelFilter": [
    "Фильтр по уровню",
    "Level filter",
  ],
  "PF2E.Platform.Compendium.MinLevel": [
    "Минимальный уровень",
    "Minimum level",
  ],
  "PF2E.Platform.Compendium.MaxLevel": [
    "Максимальный уровень",
    "Maximum level",
  ],
  "PF2E.Platform.Compendium.PriceMinPlaceholder": [
    "напр. 0 мм",
    "e.g. 0 cp",
  ],
  "PF2E.Platform.Compendium.PriceMaxPlaceholder": [
    "напр. 10 зм",
    "e.g. 10 gp",
  ],
  "PF2E.Platform.Compendium.MinPrice": [
    "Минимальная цена",
    "Minimum price",
  ],
  "PF2E.Platform.Compendium.MaxPrice": [
    "Максимальная цена",
    "Maximum price",
  ],
  "PF2E.Platform.Compendium.PriceHint": [
    "Форматы: «5 зм», «10 см», «4 gp». 1 зм = 10 см = 100 мм.",
    "Formats: “5 gp”, “10 sp”, “4 cp”. 1 gp = 10 sp = 100 cp.",
  ],
  "PF2E.Platform.Compendium.ClearAll": [
    "Очистить все фильтры",
    "Clear all filters",
  ],
  "PF2E.Platform.Compendium.TraitSearchPlaceholder": [
    "Поиск признака…",
    "Search traits…",
  ],
  "PF2E.Platform.Compendium.TraitSearchAria": [
    "Поиск признака",
    "Search traits",
  ],
  "PF2E.Platform.Compendium.TraitsAria": ["Признаки", "Traits"],
  "PF2E.Platform.Compendium.NoTraits": [
    "Признаки не найдены.",
    "No traits found.",
  ],
  "PF2E.Platform.Compendium.TraitHint": [
    "✓ включает тег (AND), ✕ исключает его, повторный ✕ сбрасывает.",
    "✓ includes the tag (AND), ✕ excludes it, clicking ✕ again resets.",
  ],
  "PF2E.Platform.Compendium.TraitIn": [
    "Включён: показаны только предметы с этим признаком. Нажмите, чтобы исключить.",
    "Included: only entries with this trait are shown. Click to exclude.",
  ],
  "PF2E.Platform.Compendium.TraitOut": [
    "Исключён: предметы с этим признаком скрыты. Нажмите, чтобы сбросить.",
    "Excluded: entries with this trait are hidden. Click to reset.",
  ],
  "PF2E.Platform.Compendium.TraitNone": [
    "Нажмите, чтобы включить признак.",
    "Click to include this trait.",
  ],
  "PF2E.Platform.Compendium.ResultsLoading": ["Загрузка…", "Loading…"],
  "PF2E.Platform.Compendium.ResultsShown": [
    "Показано: {count}",
    "Showing: {count}",
  ],
  "PF2E.Platform.Compendium.ResultsShownOf": [
    "Показано: {count} из {total}",
    "Showing: {count} of {total}",
  ],
  "PF2E.Platform.Compendium.ResultsTotal": [
    "Записей: {count}",
    "Entries: {count}",
  ],
  "PF2E.Platform.Compendium.CatalogError": [
    "Не удалось загрузить каталог: {error}",
    "Failed to load the catalogue: {error}",
  ],
  "PF2E.Platform.Compendium.ShowMore": [
    "Показать ещё",
    "Show more",
  ],
  "PF2E.Platform.Compendium.DragHint": [
    "Перетащите карточку на лист персонажа — payload:",
    "Drag a card onto a character sheet — payload:",
  ],
  "PF2E.Platform.Compendium.DetailLevel": ["Уровень", "Level"],
  "PF2E.Platform.Compendium.DetailLoading": [
    "Загрузка описания…",
    "Loading description…",
  ],
  "PF2E.Platform.Compendium.DetailError": [
    "Не удалось загрузить описание: {error}",
    "Failed to load the description: {error}",
  ],
  "PF2E.Platform.Compendium.DetailEmpty": [
    "Описание отсутствует.",
    "No description.",
  ],
  "PF2E.Platform.Compendium.DetailClose": [
    "Закрыть описание",
    "Close description",
  ],
  "PF2E.Platform.Compendium.CardLevel": ["ур.", "lvl"],

  // Compendium accordions.
  "PF2E.Platform.Compendium.Accordion.Rarity": ["Редкость", "Rarity"],
  "PF2E.Platform.Compendium.Accordion.ItemTypes": [
    "Типы инвентаря",
    "Item types",
  ],
  "PF2E.Platform.Compendium.Accordion.ArmorFilters": [
    "Фильтры доспехов",
    "Armor filters",
  ],
  "PF2E.Platform.Compendium.Accordion.WeaponFilters": [
    "Фильтры оружия",
    "Weapon filters",
  ],
  "PF2E.Platform.Compendium.Accordion.Price": ["Цена", "Price"],
  "PF2E.Platform.Compendium.Accordion.Categories": [
    "Категории",
    "Categories",
  ],
  "PF2E.Platform.Compendium.Accordion.Traditions": ["Обычаи", "Traditions"],
  "PF2E.Platform.Compendium.Accordion.Ranks": ["Ранги", "Ranks"],
  "PF2E.Platform.Compendium.Accordion.Sizes": ["Размеры", "Sizes"],
  "PF2E.Platform.Compendium.Accordion.Skills": ["Навыки", "Skills"],
  "PF2E.Platform.Compendium.Accordion.Traits": ["Признаки", "Traits"],
  "PF2E.Platform.Compendium.Filter.SpellCategories": [
    "Категории заклинаний",
    "Spell categories",
  ],
  "PF2E.Platform.Compendium.Filter.MagicTraditions": [
    "Магические обычаи",
    "Magical traditions",
  ],
  "PF2E.Platform.Compendium.Filter.SpellRanks": [
    "Ранги заклинаний",
    "Spell ranks",
  ],
  "PF2E.Platform.Compendium.Filter.CreatureSizes": [
    "Размеры существ",
    "Creature sizes",
  ],
  "PF2E.Platform.Compendium.Filter.FeatCategories": [
    "Категории черт",
    "Feat categories",
  ],
  "PF2E.Platform.Compendium.Filter.Skills": ["Навыки", "Skills"],

  // ------------------------------------------------------------- settings
  "PF2E.Platform.Settings.Title": ["Настройки", "Settings"],
  "PF2E.Platform.Settings.System": ["Система", "System"],
  "PF2E.Platform.Settings.Version": ["Версия", "Version"],
  "PF2E.Platform.Settings.LanguageSection": [
    "Язык компендиумов и UI",
    "Compendium and UI language",
  ],
  "PF2E.Platform.Settings.LanguageAria": [
    "Язык компендиумов и интерфейса",
    "Compendium and interface language",
  ],
  "PF2E.Platform.Settings.LanguageHint": [
    "Названия и описания компендиума, а также локализованные элементы листа персонажа переключаются сразу. Выбор сохраняется в браузере и применяется при следующем запуске или перезагрузке.",
    "Compendium names and descriptions as well as the localized character-sheet elements switch immediately. The choice is stored in the browser and applied on the next launch or reload.",
  ],
  "PF2E.Platform.Settings.WorldManagement": [
    "Управление миром",
    "World Management",
  ],
  "PF2E.Platform.Settings.DownloadWorld": [
    "⬇ Скачать мир",
    "⬇ Download World",
  ],
  "PF2E.Platform.Settings.Downloading": ["⏳ Скачивание…", "⏳ Downloading…"],
  "PF2E.Platform.Settings.UploadWorld": [
    "⬆ Загрузить мир",
    "⬆ Upload World",
  ],
  "PF2E.Platform.Settings.Uploading": ["⏳ Загрузка…", "⏳ Uploading…"],
  "PF2E.Platform.Settings.WorldHint": [
    "Экспорт отдаёт текущий session.json. Импорт перезаписывает мир и перезагружает всех подключённых клиентов.",
    "Export returns the current session.json. Import overwrites the world and reloads every connected client.",
  ],
  "PF2E.Platform.Settings.WorldGmOnly": [
    "Управление миром доступно только мастеру.",
    "World management is only available to the GM.",
  ],
  "PF2E.Platform.Settings.GameSettings": [
    "🎲 Настройки игры",
    "🎲 Game Settings",
  ],
  "PF2E.Platform.Settings.ControlSettings": [
    "🎮 Настройки управления",
    "🎮 Control Settings",
  ],
  "PF2E.Platform.Settings.ExportDone": [
    "Мир скачан как world-export.json.",
    "The world was downloaded as world-export.json.",
  ],
  "PF2E.Platform.Settings.ExportError": [
    "Не удалось скачать мир: {error}",
    "Failed to download the world: {error}",
  ],
  "PF2E.Platform.Settings.ImportTitle": ["Импорт мира", "Import World"],
  "PF2E.Platform.Settings.ImportMessage": [
    "Вы уверены? Текущий мир будет безвозвратно удалён.",
    "Are you sure? The current world will be permanently deleted.",
  ],
  "PF2E.Platform.Settings.ImportConfirm": [
    "Загрузить мир",
    "Upload World",
  ],
  "PF2E.Platform.Settings.ImportDone": [
    "Мир импортирован. Перезагрузка клиентов…",
    "World imported. Reloading clients…",
  ],
  "PF2E.Platform.Settings.ImportError": [
    "Не удалось импортировать мир: {error}",
    "Failed to import the world: {error}",
  ],
  "PF2E.Platform.Settings.UnknownError": [
    "неизвестная ошибка",
    "unknown error",
  ],

  // ------------------------------------------------------------- directory
  "PF2E.Platform.Directory.Scenes": ["Сцены", "Scenes"],
  "PF2E.Platform.Directory.Actors": ["Актёры", "Actors"],
  "PF2E.Platform.Directory.Items": ["Предметы", "Items"],
  "PF2E.Platform.Directory.Journals": ["Журналы", "Journals"],
  "PF2E.Platform.Directory.CreateScene": ["Создать сцену", "Create Scene"],
  "PF2E.Platform.Directory.CreateActor": ["Создать актёра", "Create Actor"],
  "PF2E.Platform.Directory.CreateItem": ["Создать предмет", "Create Item"],
  "PF2E.Platform.Directory.CreateJournal": [
    "Создать запись",
    "Create Journal Entry",
  ],
  "PF2E.Platform.Directory.SearchScenes": [
    "Поиск в сценах…",
    "Search scenes…",
  ],
  "PF2E.Platform.Directory.SearchActors": [
    "Поиск в актёрах…",
    "Search actors…",
  ],
  "PF2E.Platform.Directory.SearchItems": [
    "Поиск в предметах…",
    "Search items…",
  ],
  "PF2E.Platform.Directory.SearchJournals": [
    "Поиск в журналах…",
    "Search journals…",
  ],
  "PF2E.Platform.Directory.EmptyScenes": [
    "Сцен пока нет.",
    "No scenes yet.",
  ],
  "PF2E.Platform.Directory.EmptyActors": [
    "Актёров пока нет.",
    "No actors yet.",
  ],
  "PF2E.Platform.Directory.EmptyItems": [
    "Предметов пока нет.",
    "No items yet.",
  ],
  "PF2E.Platform.Directory.EmptyJournals": [
    "Записей пока нет.",
    "No journal entries yet.",
  ],
  "PF2E.Platform.Directory.CreateFolder": [
    "📁 Создать папку",
    "📁 Create Folder",
  ],
  "PF2E.Platform.Directory.NewRecord": ["Новая запись", "New entry"],
  "PF2E.Platform.Directory.Sort": ["Сортировка", "Sorting"],
  "PF2E.Platform.Directory.SortAlpha": ["По алфавиту", "Alphabetical"],
  "PF2E.Platform.Directory.SortManual": ["Ручной порядок", "Manual order"],
  "PF2E.Platform.Directory.FolderNamePlaceholder": [
    "Название папки",
    "Folder name",
  ],
  "PF2E.Platform.Directory.ColorHex": ["Цвет (HEX)", "Color (HEX)"],
  "PF2E.Platform.Directory.FolderColor": ["Цвет папки", "Folder color"],
  "PF2E.Platform.Directory.EditFolder": ["Изменить папку", "Edit folder"],
  "PF2E.Platform.Directory.DefaultFolderColor": ["По умолчанию", "Default"],
  "PF2E.Platform.Directory.QuickColors": ["Быстрые цвета", "Quick colors"],
  "PF2E.Platform.Directory.ResetFolderColor": ["Сбросить цвет", "Reset color"],
  "PF2E.Platform.Directory.ErrorUpdateFolder": ["Не удалось обновить папку.", "Failed to update the folder."],
  "PF2E.Platform.Directory.ErrorReorder": ["Не удалось изменить порядок.", "Failed to reorder directory entries."],
  "PF2E.Platform.Directory.FolderEmpty": ["Папка пуста", "Folder is empty"],
  "PF2E.Platform.Directory.RootFolder": ["Корень", "Root"],
  "PF2E.Platform.Directory.ExpandFolder": [
    "Развернуть папку",
    "Expand folder",
  ],
  "PF2E.Platform.Directory.CollapseFolder": [
    "Свернуть папку",
    "Collapse folder",
  ],
  "PF2E.Platform.Directory.CreateInFolder": [
    'Создать в папке "{name}"',
    'Create in folder "{name}"',
  ],
  "PF2E.Platform.Directory.Type": ["Тип", "Type"],
  "PF2E.Platform.Directory.ItemType": ["Тип предмета", "Item type"],
  "PF2E.Platform.Directory.PlayerCharacter": [
    "Персонаж игрока",
    "Player Character",
  ],
  "PF2E.Platform.Directory.GmCharacter": [
    "Персонаж мастера",
    "GM Character",
  ],
  "PF2E.Platform.Directory.NoPages": ["Нет страниц", "No pages"],
  "PF2E.Platform.Directory.Pages": ["стр.", "pages"],
  "PF2E.Platform.Directory.Scene": ["Сцена", "Scene"],
  "PF2E.Platform.Directory.Item": ["Предмет", "Item"],
  "PF2E.Platform.Directory.CreatureLevel": [
    "Существо {level}",
    "Creature {level}",
  ],
  "PF2E.Platform.Directory.LevelSuffix": [
    "{level}-й уровень",
    "Level {level}",
  ],
  "PF2E.Platform.Directory.NoConnection": [
    "Нет соединения с сервером.",
    "No connection to the server.",
  ],
  "PF2E.Platform.Directory.ErrorCreateFolder": [
    "Не удалось создать папку.",
    "Failed to create the folder.",
  ],
  "PF2E.Platform.Directory.ErrorCreateEntry": [
    "Не удалось создать запись.",
    "Failed to create the entry.",
  ],
  "PF2E.Platform.Directory.ErrorImportActor": [
    "Не удалось импортировать данные.",
    "Failed to import the actor data.",
  ],
  "PF2E.Platform.Directory.ErrorReadActor": [
    "Не удалось прочитать JSON-файл актёра.",
    "Failed to read the actor JSON file.",
  ],
  "PF2E.Platform.Directory.ErrorReadFile": [
    "Не удалось прочитать файл.",
    "Failed to read the file.",
  ],
  "PF2E.Platform.Directory.ErrorCopyActor": [
    "Не удалось создать копию актёра.",
    "Failed to duplicate the actor.",
  ],
  "PF2E.Platform.Directory.ErrorCopyScene": [
    "Не удалось создать копию сцены.",
    "Failed to duplicate the scene.",
  ],
  "PF2E.Platform.Directory.ErrorDeleteActor": [
    "Не удалось удалить актёра.",
    "Failed to delete the actor.",
  ],
  "PF2E.Platform.Directory.DeleteActorTitle": [
    "Удалить актёра",
    "Delete Actor",
  ],
  "PF2E.Platform.Directory.DeleteActorMessage": [
    'Удалить актёра "{name}"? Лист персонажа и все его данные будут потеряны.',
    'Delete actor "{name}"? The character sheet and all of its data will be lost.',
  ],
  "PF2E.Platform.Directory.CopySuffix": [" (Копия)", " (Copy)"],
  "PF2E.Platform.Directory.ActorNotSynced": [
    "Актёр ещё не синхронизирован.",
    "Actor is not synchronized yet.",
  ],
  "PF2E.Platform.Directory.AccessDenied": ["Нет доступа", "Access denied"],
  "PF2E.Platform.Directory.Misc": ["Прочее", "Miscellaneous"],
  "PF2E.Platform.Directory.Ownership": [
    "Настройка владения",
    "Ownership Configuration",
  ],
  "PF2E.Platform.Directory.DragActorHint": [
    "перетащите на холст, чтобы создать токен; ПКМ — меню",
    "drag onto the canvas to create a token; right-click for the menu",
  ],
  "PF2E.Platform.Directory.ReadOnlyHint": [
    "лист доступен только для чтения",
    "sheet is read-only",
  ],

  // Scene cards and context menu.
  "PF2E.Platform.Scene.Active": ["Активная сцена", "Active scene"],
  "PF2E.Platform.Scene.InFolder": ["В папке", "In folder"],
  "PF2E.Platform.Scene.Configure": [
    'Настроить сцену "{name}"',
    'Configure scene "{name}"',
  ],
  "PF2E.Platform.Scene.ConfigureAria": [
    "Настроить сцену {name}",
    "Configure scene {name}",
  ],
  "PF2E.Platform.Scene.ConfigTitle": ["Настройки сцены", "Scene Configuration"],
  "PF2E.Platform.Scene.ConfigBasicTab": ["Основное", "Basic"],
  "PF2E.Platform.Scene.ConfigGridTab": ["Сетка", "Grid"],
  "PF2E.Platform.Scene.ConfigName": ["Название сцены", "Scene Name"],
  "PF2E.Platform.Scene.ConfigImage": ["Фоновое изображение", "Background Image"],
  "PF2E.Platform.Scene.ConfigImageUrl": ["URL изображения", "Image URL"],
  "PF2E.Platform.Scene.ConfigUpload": ["Загрузить файл", "Upload File"],
  "PF2E.Platform.Scene.ConfigBackgroundColor": ["Цвет фона вне карты", "Background Color Outside Map"],
  "PF2E.Platform.Scene.ConfigWidth": ["Ширина (пикс.)", "Width (px)"],
  "PF2E.Platform.Scene.ConfigHeight": ["Высота (пикс.)", "Height (px)"],
  "PF2E.Platform.Scene.ConfigAspectLock": ["Сохранить пропорции", "Lock Aspect Ratio"],
  "PF2E.Platform.Scene.ConfigImageDimensions": ["По изображению", "From Image"],
  "PF2E.Platform.Scene.ConfigPadding": ["Отступ вокруг изображения", "Image Padding"],
  "PF2E.Platform.Scene.ConfigOffset": ["Смещение сетки", "Grid Offset"],
  "PF2E.Platform.Scene.ConfigOffsetX": ["X (пикс.)", "X (px)"],
  "PF2E.Platform.Scene.ConfigOffsetY": ["Y (пикс.)", "Y (px)"],
  "PF2E.Platform.Scene.ConfigGridType": ["Тип сетки", "Grid Type"],
  "PF2E.Platform.Scene.GridSquare": ["Квадратная (Square)", "Square"],
  "PF2E.Platform.Scene.Gridless": ["Без сетки (Gridless)", "Gridless"],
  "PF2E.Platform.Scene.GridHexOdd": ["Гексагональная — нечёт. (Hex Odd)", "Hexagonal — Odd"],
  "PF2E.Platform.Scene.GridHexEven": ["Гексагональная — чёт. (Hex Even)", "Hexagonal — Even"],
  "PF2E.Platform.Scene.ConfigGridSize": ["Размер клетки (пикс.)", "Grid Size (px)"],
  "PF2E.Platform.Scene.ConfigGridDistance": ["Дистанция", "Distance"],
  "PF2E.Platform.Scene.ConfigGridUnits": ["Единицы", "Units"],
  "PF2E.Platform.Scene.ConfigGridLineWidth": ["Толщина линий сетки (px)", "Grid Line Width (px)"],
  "PF2E.Platform.Scene.ConfigGridColor": ["Цвет сетки", "Grid Color"],
  "PF2E.Platform.Scene.ConfigGridAlpha": ["Непрозрачность сетки", "Grid Opacity"],
  "PF2E.Platform.Scene.ConfigCancel": ["Отмена", "Cancel"],
  "PF2E.Platform.Scene.ConfigSave": ["Сохранить", "Save"],
  "PF2E.Platform.Scene.ConfigNoImage": ["Нет изображения", "No image"],
  "PF2E.Platform.Scene.AlreadyActive": [
    '"{name}" уже активна',
    '"{name}" is already active',
  ],
  "PF2E.Platform.Scene.Activate": [
    'Активировать сцену "{name}"',
    'Activate scene "{name}"',
  ],
  "PF2E.Platform.Scene.AlreadyActiveAria": [
    "Сцена {name} уже активна",
    "Scene {name} is already active",
  ],
  "PF2E.Platform.Scene.ActivateAria": [
    "Активировать сцену {name}",
    "Activate scene {name}",
  ],
  "PF2E.Platform.Scene.ActiveBadge": ["✓ Активна", "✓ Active"],
  "PF2E.Platform.Scene.ActivateButton": ["Активировать", "Activate"],
  "PF2E.Platform.Scene.Menu.View": ["Просмотр", "View"],
  "PF2E.Platform.Scene.Menu.Activate": ["Активация", "Activate"],
  "PF2E.Platform.Scene.Menu.Preload": ["Предзагрузить", "Preload"],
  "PF2E.Platform.Scene.Menu.Export": ["Экспорт данных", "Export Data"],
  "PF2E.Platform.Scene.Menu.Import": ["Импорт данных", "Import Data"],
  "PF2E.Platform.Scene.Menu.Copy": ["Создать копию", "Duplicate"],
  "PF2E.Platform.Scene.Menu.Delete": ["Удалить", "Delete"],
  "PF2E.Platform.Scene.Viewing": [
    "Просмотр сцены (только мастер)",
    "Viewing scene (GM only)",
  ],
  "PF2E.Platform.Scene.Preloaded": [
    "Сцена «{name}» предзагружается у всех участников.",
    'Scene "{name}" is preloading for all participants.',
  ],
  "PF2E.Platform.Scene.ExportEmpty": [
    "В файле нет корректных данных сцены.",
    "The file does not contain valid scene data.",
  ],
  "PF2E.Platform.Scene.CopySuffix": [" (Копия)", " (Copy)"],
  "PF2E.Platform.Scene.DeleteTitle": ["Удалить сцену", "Delete Scene"],
  "PF2E.Platform.Scene.DeleteMessage": [
    'Удалить сцену "{name}"? Все стены, рисунки, свет и токены этой сцены будут потеряны.',
    'Delete scene "{name}"? All walls, drawings, lights and tokens on this scene will be lost.',
  ],
  "PF2E.Platform.Scene.Deleted": ["Сцена удалена.", "Scene deleted."],
  "PF2E.Platform.Scene.Copied": ["Сцена скопирована.", "Scene duplicated."],
  "PF2E.Platform.Scene.ExportFailed": [
    "Не удалось экспортировать сцену.",
    "Failed to export the scene.",
  ],
  "PF2E.Platform.Scene.ImportFailed": [
    "Не удалось импортировать сцену.",
    "Failed to import the scene.",
  ],
  "PF2E.Platform.Scene.ActivateFailed": [
    "Не удалось активировать сцену.",
    "Failed to activate the scene.",
  ],
  "PF2E.Platform.Scene.ConfigFailed": [
    "Не удалось сохранить настройки сцены.",
    "Failed to save the scene settings.",
  ],
  "PF2E.Platform.Scene.ConfigGmOnly": [
    "Только Мастер может настраивать сцены.",
    "Only the GM can configure scenes.",
  ],
  "PF2E.Platform.Scene.OwnershipGmOnly": [
    "Только Мастер может настраивать владение.",
    "Only the GM can configure ownership.",
  ],
  "PF2E.Platform.Scene.ImportInvalid": [
    "В файле нет корректного объекта actor.system.",
    "The file does not contain a valid actor.system object.",
  ],

  // ------------------------------------------------------------ biography
  "PF2E.Platform.Sheet.Skills": ["Навыки", "Skills"],
  "PF2E.Platform.Sheet.Level": ["Уровень", "Level"],
  "PF2E.Platform.Sheet.SkillCheck": ["Проверка", "Check"],
  "PF2E.Platform.Sheet.BlindCheck": ["Тайная проверка", "Secret check"],
  "PF2E.Platform.Sheet.SecretSuffix": ["(тайно)", "(secret)"],
  "PF2E.Platform.Sheet.ArmorPenalty": ["Штраф брони", "Armor penalty"],
  "PF2E.Platform.Sheet.ArmorCheckPenalty": [
    "Штраф проверок от брони",
    "Armor check penalty",
  ],
  "PF2E.Platform.Sheet.Lore": ["Знания", "Lore"],
  "PF2E.Platform.Sheet.AddLore": ["+ Добавить знание", "+ Add Lore"],
  "PF2E.Platform.Sheet.NoLore": ["Знаний пока нет.", "No lore yet."],
  "PF2E.Platform.Biography.Tab": ["Биография", "Biography"],
  "PF2E.Platform.Biography.Character": ["Характер", "Character"],
  "PF2E.Platform.Biography.Edit": ["Редактировать", "Edit"],
  "PF2E.Platform.Biography.Save": ["Сохранить", "Save"],
  "PF2E.Platform.Biography.Cancel": ["Отмена", "Cancel"],
  "PF2E.Platform.Biography.Empty": [
    "Нажмите на карандаш, чтобы заполнить.",
    "Click the pencil to fill this in.",
  ],
  "PF2E.Platform.Biography.AddEntry": ["Добавить", "Add"],
  "PF2E.Platform.Biography.EntryPlaceholder": [
    "Новая запись…",
    "New entry…",
  ],
  "PF2E.Platform.Biography.RemoveEntry": [
    "Удалить запись",
    "Remove entry",
  ],

  // ---------------------------------------------------------- libraries
  "PF2E.Platform.Library.Title": ["Библиотеки", "Compendium Packs"],
  "PF2E.Platform.Library.Loading": [
    "Загрузка библиотек…",
    "Loading compendium packs…",
  ],
  "PF2E.Platform.Library.LoadError": [
    "Не удалось загрузить библиотеки.",
    "Failed to load the compendium packs.",
  ],
  "PF2E.Platform.Library.ErrorPrefix": [
    "Ошибка загрузки: {error}",
    "Failed to load: {error}",
  ],
  "PF2E.Platform.Library.Open": ["Открыть каталог", "Open pack"],
  "PF2E.Platform.Library.Entries": ["{count} записей", "{count} entries"],
  "PF2E.Platform.Library.Unavailable": [
    "Каталог недоступен",
    "Pack unavailable",
  ],
  "PF2E.Platform.Library.FolderCharacterCreation": [
    "Создание персонажа",
    "Character Creation",
  ],
  "PF2E.Platform.Library.FolderGmTools": [
    "Инструменты мастера",
    "Gamemaster Tools",
  ],
  "PF2E.Platform.Library.Category.Actions": ["Действия", "Actions"],
  "PF2E.Platform.Library.Category.Spells": ["Заклинания", "Spells"],
  "PF2E.Platform.Library.Category.Feats": ["Черты", "Feats"],
  "PF2E.Platform.Library.Category.Equipment": ["Снаряжение", "Equipment"],
  "PF2E.Platform.Library.Category.Bestiary": ["Бестиарий", "Bestiary"],
  "PF2E.Platform.Library.Category.Effects": ["Эффекты", "Effects"],

  // ------------------------------------------------- character-sheet chrome
  "PF2E.Platform.Sheet.Title": ["Лист персонажа", "Character Sheet"],
  "PF2E.Platform.Sheet.NotFoundTitle": [
    "Лист персонажа не найден",
    "Character sheet not found",
  ],
  "PF2E.Platform.Sheet.NotFoundBody": [
    "Актёр был удалён или ещё не синхронизирован.",
    "The actor was deleted or has not been synchronized yet.",
  ],
  "PF2E.Platform.Sheet.AccessDenied": ["Нет доступа", "Access denied"],
  "PF2E.Platform.Sheet.Close": ["Закрыть лист", "Close sheet"],
  "PF2E.Platform.Sheet.CloseAria": [
    "Закрыть лист персонажа",
    "Close character sheet",
  ],
  "PF2E.Platform.Sheet.CloseDeniedTitle": [
    "Закрыть лист может только мастер или владелец персонажа",
    "Only the GM or the character's owner can close the sheet",
  ],
  "PF2E.Platform.Sheet.DragTitle": [
    "Перетащите за заголовок, чтобы переместить лист",
    "Drag the header to move the sheet",
  ],
  "PF2E.Platform.Sheet.ResizeAria": [
    "Изменить размер листа",
    "Resize character sheet",
  ],
  "PF2E.Platform.Sheet.ResizeTitle": [
    "Потяните, чтобы изменить размер листа",
    "Drag to resize the character sheet",
  ],
  "PF2E.Platform.Sheet.KeyStatsAria": [
    "Ключевые показатели",
    "Key statistics",
  ],
  "PF2E.Platform.Sheet.TablistAria": ["Вкладки листа", "Sheet tabs"],
  "PF2E.Platform.Sheet.Saving": ["Сохранение…", "Saving…"],
  "PF2E.Platform.Sheet.ReadOnly": ["👁 Только чтение", "👁 Read only"],
  "PF2E.Platform.Sheet.ReadOnlyObserverTitle": [
    "Наблюдатель: лист доступен только для чтения",
    "Observer: the sheet is read-only",
  ],
  "PF2E.Platform.Sheet.ReadOnlyNoPermissionTitle": [
    "Нет прав на редактирование",
    "No permission to edit",
  ],
  "PF2E.Platform.Sheet.Unowned": ["Без владельца", "Unowned"],
  "PF2E.Platform.Sheet.PlayerOwner": ["Игрок: {name}", "Player: {name}"],
  "PF2E.Platform.Sheet.PlayerCharacter": [
    "Персонаж игрока",
    "Player Character",
  ],
  "PF2E.Platform.Sheet.LevelSuffix": ["уровень {level}", "level {level}"],
  "PF2E.Platform.Sheet.CharacterName": ["Имя персонажа", "Character name"],
  "PF2E.Platform.Sheet.AncestryNotSelected": [
    "Родословная не выбрана",
    "Ancestry not selected",
  ],
  "PF2E.Platform.Sheet.ClassNotSelected": [
    "Класс не выбран",
    "Class not selected",
  ],
  "PF2E.Platform.Sheet.Level": ["Уровень", "Level"],
  "PF2E.Platform.Sheet.XP": ["Опыт", "XP"],
  "PF2E.Platform.Sheet.Current": ["Текущие", "Current"],
  "PF2E.Platform.Sheet.Max": ["Макс.", "Max"],
  "PF2E.Platform.Sheet.Maximum": ["Максимум", "Maximum"],
  "PF2E.Platform.Sheet.TempHp": ["Временные хиты", "Temp HP"],
  "PF2E.Platform.Sheet.Mod": ["Мод.", "Mod."],
  "PF2E.Platform.Sheet.Saves": ["Спасброски", "Saves"],
  "PF2E.Platform.Sheet.SavesAndPerception": [
    "Спасброски и восприятие",
    "Saves and Perception",
  ],
  "PF2E.Platform.Sheet.Immunities": ["Иммунитеты", "Immunities"],
  "PF2E.Platform.Sheet.Weaknesses": ["Слабости", "Weaknesses"],
  "PF2E.Platform.Sheet.Resistances": ["Сопротивления", "Resistances"],
  "PF2E.Platform.Sheet.Edit": ["Редактировать", "Edit"],
  "PF2E.Platform.Sheet.None": ["Нет", "None"],
  "PF2E.Platform.Sheet.HpInputTitle": [
    "Введите число или дельту (+10 / -5)",
    "Enter a number or a delta (+10 / -5)",
  ],
  "PF2E.Platform.Sheet.MaxHpTitle": [
    "Максимальные хиты рассчитываются автоматически",
    "Maximum HP is calculated automatically",
  ],
  "PF2E.Platform.Sheet.AcExpandTitle": [
    "Нажмите, чтобы раскрыть расчёт КБ",
    "Click to expand the AC breakdown",
  ],
  "PF2E.Platform.Sheet.AcModifiersTitle": [
    "Показать слагаемые КБ и временные модификаторы",
    "Show AC components and temporary modifiers",
  ],
  "PF2E.Platform.Sheet.AcCalculatedTitle": [
    "Класс брони рассчитывается автоматически",
    "Armor Class is calculated automatically",
  ],
  "PF2E.Platform.Sheet.AcBreakdownAria": [
    "Расчёт КБ",
    "AC breakdown",
  ],
  "PF2E.Platform.Sheet.AcBreakdownTitle": [
    "Расчёт КБ",
    "AC Breakdown",
  ],
  "PF2E.Platform.Sheet.AcBase": ["База", "Base"],
  "PF2E.Platform.Sheet.AcDex": ["Ловкость", "Dexterity"],
  "PF2E.Platform.Sheet.AcDexCap": ["кап {cap}", "cap {cap}"],
  "PF2E.Platform.Sheet.AcProficiency": ["Обученность", "Proficiency"],
  "PF2E.Platform.Sheet.AcArmorBonus": ["Бонус брони", "Armor bonus"],
  "PF2E.Platform.Sheet.AcTotal": ["Итого", "Total"],
  "PF2E.Platform.Sheet.AcCloseAria": [
    "Закрыть расчёт КБ",
    "Close AC breakdown",
  ],
  "PF2E.Platform.Sheet.AcRemoveModifier": [
    "Удалить модификатор",
    "Remove modifier",
  ],
  "PF2E.Platform.Sheet.AcNamePlaceholder": ["Название", "Name"],
  "PF2E.Platform.Sheet.AcNameAria": [
    "Название модификатора КБ",
    "AC modifier name",
  ],
  "PF2E.Platform.Sheet.AcValueAria": [
    "Значение модификатора КБ",
    "AC modifier value",
  ],
  "PF2E.Platform.Sheet.AcTypeAria": [
    "Тип модификатора КБ",
    "AC modifier type",
  ],
  "PF2E.Platform.Sheet.AcStatus": ["статус", "status"],
  "PF2E.Platform.Sheet.AcCircumstance": ["обстоятельство", "circumstance"],
  "PF2E.Platform.Sheet.PerkTypeStatus": ["Статус", "Status"],
  "PF2E.Platform.Sheet.PerkTypeCircumstance": [
    "Обстоятельство",
    "Circumstance",
  ],
  "PF2E.Platform.Sheet.ArmorUnarmored": ["Без брони", "Unarmored"],
  "PF2E.Platform.Sheet.ArmorLight": ["Лёгкая броня", "Light armor"],
  "PF2E.Platform.Sheet.ArmorMedium": ["Средняя броня", "Medium armor"],
  "PF2E.Platform.Sheet.ArmorHeavy": ["Тяжёлая броня", "Heavy armor"],
  "PF2E.Platform.Sheet.PerceptionRollTitle": [
    "Бросок восприятия",
    "Perception check",
  ],
  "PF2E.Platform.Sheet.PerceptionBlindTitle": [
    "Тайная проверка (Blind Roll): результат видит только мастер",
    "Secret check (blind roll): only the GM sees the result",
  ],
  "PF2E.Platform.Sheet.PerceptionBlindAria": [
    "Тайная проверка восприятия",
    "Secret Perception check",
  ],
  "PF2E.Platform.Sheet.SpecialSensesAria": [
    "Особые чувства",
    "Special senses",
  ],
  "PF2E.Platform.Sheet.InitiativeTitle": [
    "Добавить в бой и бросить инициативу",
    "Add to combat and roll initiative",
  ],
  "PF2E.Platform.Sheet.InitiativeAria": [
    "Бросок инициативы",
    "Roll initiative",
  ],
  "PF2E.Platform.Sheet.SaveTitle": [
    "Спасбросок: {save}",
    "Saving throw: {save}",
  ],
  "PF2E.Platform.Sheet.EditSection": [
    "Редактировать: {section}",
    "Edit: {section}",
  ],
  "PF2E.Platform.Sheet.ModifierTitle": [
    "Модификатор: {value}",
    "Modifier: {value}",
  ],
  "PF2E.Platform.Sheet.SenseLowLight": [
    "СУМЕРЕЧНОЕ ЗРЕНИЕ",
    "LOW-LIGHT VISION",
  ],
  "PF2E.Platform.Sheet.SenseDarkvision": ["ТЕМНОЕ ЗРЕНИЕ", "DARKVISION"],
  "PF2E.Platform.Sheet.SenseGreaterDarkvision": [
    "УЛУЧШЕННОЕ ТЁМНОЕ ЗРЕНИЕ",
    "GREATER DARKVISION",
  ],
  "PF2E.Platform.Sheet.UsesText": ["Использует: {text}", "Uses: {text}"],
  "PF2E.Platform.Sheet.SaveFailed": [
    "Не удалось сохранить изменения.",
    "Failed to save the changes.",
  ],
  "PF2E.Platform.Sheet.ChatFailed": [
    "Не удалось отправить сообщение в чат.",
    "Failed to send the message to chat.",
  ],
  "PF2E.Platform.Sheet.InitiativeFailed": [
    "Не удалось бросить инициативу.",
    "Failed to roll initiative.",
  ],
  "PF2E.Platform.Sheet.ClassDocFailed": [
    "Не удалось загрузить документ класса. Выбор сохранён без автоматизации.",
    "Failed to load the class document. The choice was saved without automation.",
  ],
  "PF2E.Platform.Sheet.ClassUpdateFailed": [
    "Не удалось обновить классовые особенности при повышении уровня.",
    "Failed to update class features on level-up.",
  ],
  "PF2E.Platform.Sheet.SpellcastingRequired": [
    "Сначала создайте набор заклинаний: без него заклинание некуда привязать.",
    "Create a spellcasting set first; otherwise the spell has nowhere to go.",
  ],
  "PF2E.Platform.Sheet.FeatAddFailed": [
    "Не удалось добавить черту.",
    "Failed to add the feat.",
  ],
  "PF2E.Platform.Sheet.SpellAddFailed": [
    "Не удалось добавить заклинание.",
    "Failed to add the spell.",
  ],
  "PF2E.Platform.Sheet.ItemAddFailed": [
    "Не удалось добавить предмет в инвентарь.",
    "Failed to add the item to the inventory.",
  ],
  "PF2E.Platform.Sheet.ItemNotInventory": [
    "Этот документ нельзя положить в инвентарь: тип «{type}».",
    "This document cannot be placed in the inventory: type “{type}”.",
  ],

  // character tab
  "PF2E.Platform.Sheet.Portrait": ["Портрет", "Portrait"],
  "PF2E.Platform.Sheet.Character": ["Персонаж", "Character"],
  "PF2E.Platform.Sheet.TraitPlaceholder": ["Черта…", "Trait…"],
  "PF2E.Platform.Sheet.Ancestry": ["Родословная", "Ancestry"],
  "PF2E.Platform.Sheet.Heritage": ["Наследие", "Heritage"],
  "PF2E.Platform.Sheet.Background": ["Предыстория", "Background"],
  "PF2E.Platform.Sheet.Class": ["Класс", "Class"],
  "PF2E.Platform.Sheet.Deity": ["Божество", "Deity"],
  "PF2E.Platform.Sheet.Languages": ["Языки", "Languages"],
  "PF2E.Platform.Sheet.Speeds": ["Скорости", "Speeds"],
  "PF2E.Platform.Sheet.AttributeModifiers": [
    "Модификаторы атрибутов",
    "Attribute Modifiers",
  ],
  "PF2E.Platform.Sheet.ClickToChange": [
    "{name} — нажмите, чтобы изменить",
    "{name} — click to change",
  ],
  "PF2E.Platform.Sheet.ChooseCompendium": [
    "Выбрать из компендиума",
    "Choose from the compendium",
  ],
  "PF2E.Platform.Sheet.HeritageOf": [
    "Наследие · {name}",
    "Heritage · {name}",
  ],
  "PF2E.Platform.Sheet.Feet": ["фт.", "ft."],
  "PF2E.Platform.Sheet.SpeedLand": ["Скорость", "Speed"],
  "PF2E.Platform.Sheet.SpeedBurrow": ["Копание", "Burrow"],
  "PF2E.Platform.Sheet.SpeedClimb": ["Лазание", "Climb"],
  "PF2E.Platform.Sheet.SpeedFly": ["Полёт", "Fly"],
  "PF2E.Platform.Sheet.SpeedSwim": ["Плавание", "Swim"],
  "PF2E.Platform.Sheet.SizeTiny": ["Крошечный", "Tiny"],
  "PF2E.Platform.Sheet.SizeSmall": ["Маленький", "Small"],
  "PF2E.Platform.Sheet.SizeMedium": ["Средний", "Medium"],
  "PF2E.Platform.Sheet.SizeLarge": ["Большой", "Large"],
  "PF2E.Platform.Sheet.SizeHuge": ["Огромный", "Huge"],
  "PF2E.Platform.Sheet.SizeGargantuan": ["Громадный", "Gargantuan"],

  // abilities & saves
  "PF2E.Platform.Ability.Str": ["Сила", "Strength"],
  "PF2E.Platform.Ability.StrAbbr": ["СИЛ", "STR"],
  "PF2E.Platform.Ability.Dex": ["Ловкость", "Dexterity"],
  "PF2E.Platform.Ability.DexAbbr": ["ЛВК", "DEX"],
  "PF2E.Platform.Ability.Con": ["Телосложение", "Constitution"],
  "PF2E.Platform.Ability.ConAbbr": ["ТЕЛ", "CON"],
  "PF2E.Platform.Ability.Int": ["Интеллект", "Intelligence"],
  "PF2E.Platform.Ability.IntAbbr": ["ИНТ", "INT"],
  "PF2E.Platform.Ability.Wis": ["Мудрость", "Wisdom"],
  "PF2E.Platform.Ability.WisAbbr": ["МДР", "WIS"],
  "PF2E.Platform.Ability.Cha": ["Харизма", "Charisma"],
  "PF2E.Platform.Ability.ChaAbbr": ["ХАР", "CHA"],
  "PF2E.Platform.Save.Fortitude": ["Стойкость", "Fortitude"],
  "PF2E.Platform.Save.Reflex": ["Реакция", "Reflex"],
  "PF2E.Platform.Save.Will": ["Воля", "Will"],
  "PF2E.Platform.Sheet.Perception": ["Восприятие", "Perception"],

  // proficiency ranks
  "PF2E.Platform.Rank.Untrained": ["Не владеет", "Untrained"],
  "PF2E.Platform.Rank.UntrainedTitle": ["Нет владения", "Untrained"],
  "PF2E.Platform.Rank.Trained": ["Обучен", "Trained"],
  "PF2E.Platform.Rank.TrainedTitle": ["Обучен (+2)", "Trained (+2)"],
  "PF2E.Platform.Rank.Expert": ["Эксперт", "Expert"],
  "PF2E.Platform.Rank.ExpertTitle": ["Эксперт (+4)", "Expert (+4)"],
  "PF2E.Platform.Rank.Master": ["Мастер", "Master"],
  "PF2E.Platform.Rank.MasterTitle": ["Мастер (+6)", "Master (+6)"],
  "PF2E.Platform.Rank.Legendary": ["Легенда", "Legendary"],
  "PF2E.Platform.Rank.LegendaryTitle": [
    "Легенда (+8)",
    "Legendary (+8)",
  ],
  "PF2E.Platform.Sheet.RankMinimum": ["минимум: {rank}", "minimum: {rank}"],

  // combat tab
  "PF2E.Platform.Sheet.Attacks": ["Атаки", "Attacks"],
  "PF2E.Platform.Sheet.WeaponsInHands": [
    "Оружие в руках и безоружные удары",
    "Held weapons and unarmed strikes",
  ],
  "PF2E.Platform.Sheet.AddAttack": ["+ Добавить атаку", "+ Add Attack"],
  "PF2E.Platform.Sheet.NoAttacks": [
    "Атак пока нет. Возьмите оружие в руки во вкладке «Инвентарь».",
    "No attacks yet. Hold a weapon in the Inventory tab.",
  ],
  "PF2E.Platform.Sheet.DragAttackToHotbar": [
    "Перетащите атаку в хотбар: {name}",
    "Drag the attack to the hotbar: {name}",
  ],
  "PF2E.Platform.Sheet.HandsHeld": ["{count} рук.", "{count} hands."],
  "PF2E.Platform.Sheet.AttackTitle": [
    "Атака: {formula} · {name}",
    "Attack: {formula} · {name}",
  ],
  "PF2E.Platform.Sheet.SecondAttack": [
    "Второй удар: {label}",
    "Second attack: {label}",
  ],
  "PF2E.Platform.Sheet.ThirdAttack": [
    "Третий удар: {label}",
    "Third attack: {label}",
  ],
  "PF2E.Platform.Sheet.DamageTitle": ["Урон: {formula}", "Damage: {formula}"],
  "PF2E.Platform.Sheet.Crit": ["💥 Крит", "💥 Crit"],
  "PF2E.Platform.Sheet.CritTitle": [
    "Критический урон: {formula}",
    "Critical damage: {formula}",
  ],
  "PF2E.Platform.Sheet.CritDamageSuffix": [
    "— критический урон",
    "— critical damage",
  ],
  "PF2E.Platform.Sheet.CritMacroName": [
    "{name} (крит)",
    "{name} (crit)",
  ],
  "PF2E.Platform.Sheet.Damage": ["Урон", "Damage"],
  "PF2E.Platform.Sheet.AttackSuffix": ["— атака", "— attack"],
  "PF2E.Platform.Sheet.DamageSuffix": ["— урон", "— damage"],
  "PF2E.Platform.Sheet.DamageMacroName": ["{name} (урон)", "{name} (damage)"],
  "PF2E.Platform.Sheet.SecondSuffix": ["(2-й)", "(2nd)"],
  "PF2E.Platform.Sheet.ThirdSuffix": ["(3-й)", "(3rd)"],
  "PF2E.Platform.Sheet.ActionFeatures": [
    "Действия и особенности",
    "Actions and Features",
  ],
  "PF2E.Platform.Sheet.FromFeatsHint": [
    "От черт и классовых особенностей",
    "From feats and class features",
  ],
  "PF2E.Platform.Sheet.AddAction": ["+ Добавить действие", "+ Add Action"],
  "PF2E.Platform.Sheet.NoFeatureActions": [
    "Действий от черт и особенностей пока нет.",
    "No actions from feats and features yet.",
  ],
  "PF2E.Platform.Sheet.Raised": ["поднят", "raised"],
  "PF2E.Platform.Sheet.SendToChat": ["Отправить в чат", "Send to chat"],
  "PF2E.Platform.Sheet.LowerShield": ["Опустить щит", "Lower shield"],
  "PF2E.Platform.Sheet.RaiseShield": [
    "Поднять щит (бонус к КБ)",
    "Raise shield (AC bonus)",
  ],
  "PF2E.Platform.Sheet.Lower": ["Опустить", "Lower"],
  "PF2E.Platform.Sheet.Raise": ["Поднять", "Raise"],
  "PF2E.Platform.Sheet.ShieldRaiseAction": ["Поднять щит", "Raise a Shield"],
  "PF2E.Platform.Sheet.ManipulateTrait": ["манипуляция", "manipulate"],
  "PF2E.Platform.Sheet.ShieldRaisedDescription": [
    "Щит поднят: {name} даёт бонус к КБ.",
    "Shield raised: {name} grants its AC bonus.",
  ],
  "PF2E.Platform.Sheet.ShieldRaiseDescription": [
    "Поднимите {name}, чтобы получить его бонус к КБ до начала вашего следующего хода.",
    "Raise {name} to gain its AC bonus until the start of your next turn.",
  ],
  "PF2E.Platform.Sheet.Shield": ["щит", "shield"],
  "PF2E.Platform.Sheet.Toggles": ["Переключатели", "Toggles"],
  "PF2E.Platform.Sheet.RollOptions": [
    "Опции правил (RollOption)",
    "Rule options (RollOption)",
  ],
  "PF2E.Platform.Sheet.NoToggles": [
    "У этого персонажа нет включаемых эффектов.",
    "This character has no toggleable effects.",
  ],
  "PF2E.Platform.Sheet.Weapons": ["Оружие", "Weapons"],
  "PF2E.Platform.Sheet.WeaponsHint": [
    "В руках / надето / в рюкзаке",
    "Held / worn / stowed",
  ],
  "PF2E.Platform.Sheet.NoWeapons": ["Оружия нет.", "No weapons."],
  "PF2E.Platform.Sheet.QuantityBulk": [
    "{count} шт. · масса {bulk}",
    "{count} × · Bulk {bulk}",
  ],
  "PF2E.Platform.Sheet.EditAttack": ["Изменить атаку", "Edit Attack"],
  "PF2E.Platform.Sheet.NewAttack": ["Новая атака", "New Attack"],
  "PF2E.Platform.Sheet.EditAction": ["Изменить действие", "Edit Action"],
  "PF2E.Platform.Sheet.NewAction": ["Новое действие", "New Action"],

  // inventory
  "PF2E.Platform.Sheet.CoinPP": ["ПМ", "PP"],
  "PF2E.Platform.Sheet.CoinGP": ["ЗМ", "GP"],
  "PF2E.Platform.Sheet.CoinSP": ["СМ", "SP"],
  "PF2E.Platform.Sheet.CoinCP": ["ММ", "CP"],
  "PF2E.Platform.Sheet.Equipment": ["Экипировка", "Equipment"],
  "PF2E.Platform.Sheet.ItemCountBulk": [
    "{count} предмет(ов) · масса {bulk}",
    "{count} item(s) · Bulk {bulk}",
  ],
  "PF2E.Platform.Sheet.AddItem": ["+ Добавить предмет", "+ Add Item"],
  "PF2E.Platform.Sheet.InventoryHint": [
    "Перетащите предмет из компендиума на лист персонажа. Оружие в руках автоматически появляется во вкладке «Бой».",
    "Drag an item from the compendium onto the character sheet. Weapons in hand automatically appear in the Combat tab.",
  ],
  "PF2E.Platform.Sheet.Empty": ["Пусто.", "Empty."],
  "PF2E.Platform.Sheet.ItemLevelShort": ["ур. {level}", "lvl {level}"],
  "PF2E.Platform.Sheet.BulkMass": ["{bulk} масса", "Bulk {bulk}"],
  "PF2E.Platform.Sheet.CarriedTitle": [
    "Статус ношения предмета",
    "Item carried status",
  ],
  "PF2E.Platform.Sheet.CarriedAria": [
    "Ношение: {name}",
    "Carried: {name}",
  ],
  "PF2E.Platform.Sheet.CarriedHeld": ["В руках", "Held"],
  "PF2E.Platform.Sheet.CarriedWorn": ["Надето", "Worn"],
  "PF2E.Platform.Sheet.CarriedStowed": ["В рюкзаке", "Stowed"],
  "PF2E.Platform.Sheet.ShieldRaisedToggle": [
    "Поднят ли щит",
    "Whether the shield is raised",
  ],
  "PF2E.Platform.Sheet.RaisedShort": ["Поднят", "Raised"],
  "PF2E.Platform.Sheet.HandsTitle": [
    "Сколько рук занимает предмет",
    "How many hands the item occupies",
  ],
  "PF2E.Platform.Sheet.HandsAria": [
    "Занятые руки: {name}",
    "Occupied hands: {name}",
  ],
  "PF2E.Platform.Sheet.OneHand": ["1 рука", "1 hand"],
  "PF2E.Platform.Sheet.TwoHands": ["2 руки", "2 hands"],
  "PF2E.Platform.Sheet.Divest": ["Изъять инвеституру", "Divest"],
  "PF2E.Platform.Sheet.Invest": ["Инвестировать", "Invest"],
  "PF2E.Platform.Sheet.EditItem": ["Изменить (карточка предмета)", "Edit (item sheet)"],
  "PF2E.Platform.Sheet.Delete": ["Удалить", "Delete"],
  "PF2E.Platform.Sheet.EncumbranceBar": ["Полоса нагрузки", "Encumbrance bar"],
  "PF2E.Platform.Sheet.Overloaded": ["Перегружен", "Overloaded"],
  "PF2E.Platform.Sheet.Encumbered": ["Обременён", "Encumbered"],
  "PF2E.Platform.Sheet.Normal": ["Норма", "Normal"],
  "PF2E.Platform.Sheet.EncumbranceValue": [
    "{state}: {bulk} / {limit} (макс. {max})",
    "{state}: {bulk} / {limit} (Max {max})",
  ],
  "PF2E.Platform.Sheet.EditItemTitle": ["Изменить предмет", "Edit Item"],
  "PF2E.Platform.Sheet.NewItem": ["Новый предмет", "New Item"],
  "PF2E.Platform.Sheet.ItemGroupWeapons": ["Оружие", "Weapons"],
  "PF2E.Platform.Sheet.ItemGroupArmor": ["Броня", "Armor"],
  "PF2E.Platform.Sheet.ItemGroupEquipment": ["Снаряжение", "Equipment"],
  "PF2E.Platform.Sheet.ItemGroupConsumables": ["Расходники", "Consumables"],

  // actions
  "PF2E.Platform.Sheet.ActionEncounter": ["Столкновение", "Encounter"],
  "PF2E.Platform.Sheet.ActionExploration": ["Исследование", "Exploration"],
  "PF2E.Platform.Sheet.ActionDowntime": ["Свободное время", "Downtime"],
  "PF2E.Platform.Sheet.ActionTypesAria": ["Типы действий", "Action types"],
  "PF2E.Platform.Sheet.Actions": ["Действия", "Actions"],
  "PF2E.Platform.Sheet.ActionCost1": ["1 действие", "1 action"],
  "PF2E.Platform.Sheet.ActionCost2": ["2 действия", "2 actions"],
  "PF2E.Platform.Sheet.ActionCost3": ["3 действия", "3 actions"],
  "PF2E.Platform.Sheet.ActionCostReaction": ["Реакция", "Reaction"],
  "PF2E.Platform.Sheet.ActionCostFree": ["Свободное", "Free action"],
  "PF2E.Platform.Condition.Blinded": ["Ослеплён", "Blinded"],
  "PF2E.Platform.Condition.Clumsy": ["Неуклюжий", "Clumsy"],
  "PF2E.Platform.Condition.Confused": ["Замешательство", "Confused"],
  "PF2E.Platform.Condition.Controlled": ["Контролируемый", "Controlled"],
  "PF2E.Platform.Condition.Dazzled": ["Ослеплённый", "Dazzled"],
  "PF2E.Platform.Condition.Dead": ["Мёртв", "Dead"],
  "PF2E.Platform.Condition.Deafened": ["Оглохший", "Deafened"],
  "PF2E.Platform.Condition.Doomed": ["Обречён", "Doomed"],
  "PF2E.Platform.Condition.Drained": ["Истощён", "Drained"],
  "PF2E.Platform.Condition.Dying": ["Умирает", "Dying"],
  "PF2E.Platform.Condition.Encumbered": ["Перегружен", "Encumbered"],
  "PF2E.Platform.Condition.Enfeebled": ["Ослаблен", "Enfeebled"],
  "PF2E.Platform.Condition.Fascinated": ["Очарован", "Fascinated"],
  "PF2E.Platform.Condition.Fatigued": ["Утомлён", "Fatigued"],
  "PF2E.Platform.Condition.Fleeing": ["Бежит", "Fleeing"],
  "PF2E.Platform.Condition.Frightened": ["Испуган", "Frightened"],
  "PF2E.Platform.Condition.Grabbed": ["Схвачен", "Grabbed"],
  "PF2E.Platform.Condition.Immobilized": ["Обездвижен", "Immobilized"],
  "PF2E.Platform.Condition.OffGuard": [
    "Застигнут врасплох",
    "Off-Guard",
  ],
  "PF2E.Platform.Condition.Paralyzed": ["Парализован", "Paralyzed"],
  "PF2E.Platform.Condition.PersistentDamage": [
    "Продолжительный урон",
    "Persistent Damage",
  ],
  "PF2E.Platform.Condition.Petrified": ["Окаменел", "Petrified"],
  "PF2E.Platform.Condition.Prone": ["Лежит ничком", "Prone"],
  "PF2E.Platform.Condition.Quickened": ["Ускорен", "Quickened"],
  "PF2E.Platform.Condition.Restrained": ["Опутан", "Restrained"],
  "PF2E.Platform.Condition.Sickened": ["Тошнота", "Sickened"],
  "PF2E.Platform.Condition.Slowed": ["Замедлен", "Slowed"],
  "PF2E.Platform.Condition.Stunned": ["Ошеломлён", "Stunned"],
  "PF2E.Platform.Condition.Stupefied": ["Отуплён", "Stupefied"],
  "PF2E.Platform.Condition.Unconscious": [
    "Без сознания",
    "Unconscious",
  ],
  "PF2E.Platform.Condition.Wounded": ["Ранен", "Wounded"],

  // ------------------------------------------------------- dying (Phase 9.1)
  "PF2E.Platform.Dying.Title": [
    "Состояние при смерти",
    "Death State",
  ],
  "PF2E.Platform.Dying.Hint": ["Смерть", "Death"],
  "PF2E.Platform.Dying.Dying": ["Умирание", "Dying"],
  "PF2E.Platform.Dying.Wounded": ["Ранение", "Wounded"],
  "PF2E.Platform.Dying.Doomed": ["Обречённость", "Doomed"],
  "PF2E.Platform.Dying.DyingValue": ["Умирание {value}", "Dying {value}"],
  "PF2E.Platform.Dying.Dead": ["Мёртв", "Dead"],
  "PF2E.Platform.Dying.Stabilized": ["Стабилизирован", "Stabilized"],
  "PF2E.Platform.Dying.StabilizedWounded": [
    "Стабилизирован (Ранен {value})",
    "Stabilized (Wounded {value})",
  ],
  "PF2E.Platform.Dying.AwokeWounded": [
    "Очнулся (Ранен {value})",
    "Awake (Wounded {value})",
  ],
  "PF2E.Platform.Dying.SkullTitle": [
    "ЛКМ: +1 умирание · ПКМ: -1 умирание",
    "LMB: +1 Dying · RMB: -1 Dying",
  ],
  "PF2E.Platform.Dying.SkullAria": ["Умирание {value}", "Dying {value}"],
  "PF2E.Platform.Dying.CounterTitle": [
    "ЛКМ: +1 · ПКМ: -1",
    "LMB: +1 · RMB: -1",
  ],
  "PF2E.Platform.Dying.RecoveryTitle": [
    "Проверка восстановления",
    "Recovery Check",
  ],
  "PF2E.Platform.Dying.RecoveryButton": [
    "Восстановление (КС {dc})",
    "Recovery (DC {dc})",
  ],
  "PF2E.Platform.Dying.RecoveryReminder": [
    "{name}: Умирание {dying}. Пора бросить проверку восстановления (КС {dc}).",
    "{name}: Dying {dying}. It is time to attempt a Recovery Check (DC {dc}).",
  ],
  "PF2E.Platform.Dying.RecoveryResultTitle": [
    "Проверка восстановления (КС {dc})",
    "Recovery Check (DC {dc})",
  ],
  "PF2E.Platform.Dying.RecoveryRoll": [
    "{name}: d20 {d20} — {outcome}.",
    "{name}: d20 {d20} — {outcome}.",
  ],
  "PF2E.Platform.Dying.RecoveryChat": [
    "Проверка восстановления (КС {dc}): {d20} — {outcome}. {status}.",
    "Recovery Check (DC {dc}): {d20} — {outcome}. {status}.",
  ],
  "PF2E.Platform.Dying.OutcomeCritSuccess": [
    "Критический успех",
    "Critical Success",
  ],
  "PF2E.Platform.Dying.OutcomeSuccess": ["Успех", "Success"],
  "PF2E.Platform.Dying.OutcomeFailure": ["Провал", "Failure"],
  "PF2E.Platform.Dying.OutcomeCritFailure": [
    "Критический провал",
    "Critical Failure",
  ],
  "PF2E.Platform.Dying.UnnamedActor": [
    "Умирающий персонаж",
    "Dying creature",
  ],
  "PF2E.Platform.Dying.NoConnection": [
    "Нет соединения с сервером или актёр не найден.",
    "No server connection or the actor could not be found.",
  ],
  "PF2E.Platform.Dying.ActorMissing": [
    "Умирающий актёр не найден в директории.",
    "The dying actor is missing from the directory.",
  ],
  "PF2E.Platform.Dying.NotDying": [
    "Этот актёр больше не умирает — проверка не требуется.",
    "This actor is no longer dying — no Recovery Check is required.",
  ],
  "PF2E.Platform.Dying.RecoveryFailed": [
    "Не удалось выполнить проверку восстановления.",
    "The Recovery Check could not be completed.",
  ],
  // Hero Points, Refocus and Rest for the Night (Phase 10.4)
  "PF2E.Platform.HeroPoints.Label": ["Очки Героя", "Hero Points"],
  "PF2E.Platform.HeroPoints.TrackerTitle": [
    "ЛКМ: +1 Очко Героя · ПКМ: -1",
    "LMB: +1 Hero Point · RMB: -1",
  ],
  "PF2E.Platform.HeroPoints.StarAria": [
    "Очко Героя {value}",
    "Hero Point {value}",
  ],
  "PF2E.Platform.HeroPoints.Refocus": ["Фокусировка", "Refocus"],
  "PF2E.Platform.HeroPoints.RefocusTitle": [
    "Фокусировка: восстановить 1 очко фокуса",
    "Refocus: restore 1 Focus Point",
  ],
  "PF2E.Platform.HeroPoints.FocusFull": [
    "Пул фокуса уже полон — фокусировка не требуется.",
    "The focus pool is already full — no Refocus is needed.",
  ],
  "PF2E.Platform.HeroPoints.NoFocusPool": [
    "У персонажа нет пула фокуса.",
    "This character has no focus pool.",
  ],
  "PF2E.Platform.HeroPoints.RefocusChat": [
    "{name} фокусируется (+1 очко фокуса)",
    "{name} refocuses (+1 Focus Point)",
  ],
  "PF2E.Platform.HeroPoints.Rest": ["Ночной отдых", "Rest for the Night"],
  "PF2E.Platform.HeroPoints.RestTitle": [
    "Ночной отдых",
    "Rest for the Night",
  ],
  "PF2E.Platform.HeroPoints.RestButtonTitle": [
    "Ночной отдых: восстановить ХП, ячейки заклинаний и фокус",
    "Rest for the Night: restore HP, spell slots and focus",
  ],
  "PF2E.Platform.HeroPoints.RestConfirm": [
    "Провести ночной отдых? Восстановятся ХП, ячейки заклинаний, фокус и снимутся усталость/ранения.",
    "Rest for the night? HP, spell slots and focus are restored, and fatigue/wounds are removed.",
  ],
  "PF2E.Platform.HeroPoints.RestConfirmYes": [
    "Отдохнуть",
    "Rest",
  ],
  "PF2E.Platform.HeroPoints.RestHp": ["+{hp} ХП", "+{hp} HP"],
  "PF2E.Platform.HeroPoints.RestSlots": [
    "ячеек: {count}",
    "slots: {count}",
  ],
  "PF2E.Platform.HeroPoints.RestFocus": ["фокус: +{count}", "focus: +{count}"],
  "PF2E.Platform.HeroPoints.RestChat": [
    "{name} отдыхает ночью: {restored}. Снято: {removed}. Снижено: {reduced}.",
    "{name} rests for the night: {restored}. Removed: {removed}. Reduced: {reduced}.",
  ],
  "PF2E.Platform.HeroPoints.HeroicRecoveryButton": [
    "Героическое восстановление ({count})",
    "Heroic Recovery ({count})",
  ],
  "PF2E.Platform.HeroPoints.HeroicRecoveryTitle": [
    "Потратить все Очки Героя, чтобы снять Умирание без повышения Ранения",
    "Spend all Hero Points to remove Dying without increasing Wounded",
  ],
  "PF2E.Platform.HeroPoints.HeroicRecoveryChat": [
    "{name} тратит все Очки Героя ({spent}) и стабилизируется: Умирание снято, Ранение не растёт.",
    "{name} spends all Hero Points ({spent}) and stabilizes: Dying is removed and Wounded does not increase.",
  ],
  "PF2E.Platform.HeroPoints.NoHeroPoints": [
    "Нет Очков Героя.",
    "No Hero Points remain.",
  ],
  "PF2E.Platform.HeroPoints.NotDying": [
    "Персонаж не находится при смерти.",
    "The character is not dying.",
  ],
  "PF2E.Platform.HeroPoints.RerollButton": [
    "Перебросить (Очко Героя)",
    "Reroll (Hero Point)",
  ],
  "PF2E.Platform.HeroPoints.RerollTitle": [
    "Потратить 1 Очко Героя и перебросить проверку (Fortune)",
    "Spend 1 Hero Point to reroll the check (Fortune)",
  ],
  "PF2E.Platform.HeroPoints.RerollPrefix": [
    "[Очко Героя]",
    "[Hero Point]",
  ],
  "PF2E.Platform.HeroPoints.RerollSpent": [
    "{name}: Очко Героя потрачено — бросок переброшен.",
    "{name}: Hero Point spent — the check was rerolled.",
  ],
  "PF2E.Platform.HeroPoints.RerollFailed": [
    "Не удалось перебросить за Очко Героя.",
    "The Hero Point reroll could not be completed.",
  ],
  "PF2E.Platform.Sheet.NoActionsSection": [
    "Действий в этом разделе нет.",
    "No actions in this section.",
  ],

  // spells
  "PF2E.Platform.Sheet.SpellcastingSets": [
    "Наборы заклинаний",
    "Spellcasting Sets",
  ],
  "PF2E.Platform.Sheet.SpellcastingSetCount": [
    "{count} набор(ов)",
    "{count} set(s)",
  ],
  "PF2E.Platform.Sheet.AddSpellcastingSet": [
    "+ Добавить набор заклинаний",
    "+ Add Spellcasting Set",
  ],
  "PF2E.Platform.Sheet.SpellsDropHint": [
    "Перетащите заклинание из компендиума на нужный набор (выделен рамкой) или на эту вкладку — оно привяжется к целевому набору.",
    "Drag a spell from the compendium onto a set (highlighted) or onto this tab — it will be bound to the target set.",
  ],
  "PF2E.Platform.Sheet.FocusPoints": ["Фокус-поинты", "Focus Points"],
  "PF2E.Platform.Sheet.FocusManualMax": [
    "Ручной максимум",
    "Manual maximum",
  ],
  "PF2E.Platform.Sheet.FocusDerivedMax": [
    "Максимум = число изученных заклинаний фокусировки (не более 3)",
    "Maximum = number of known focus spells (up to 3)",
  ],
  "PF2E.Platform.Sheet.FocusKnown": ["изучено: {count}", "known: {count}"],
  "PF2E.Platform.Sheet.FocusAria": ["Очки фокуса", "Focus Points"],
  "PF2E.Platform.Sheet.Auto": ["↺ Авто", "↺ Auto"],
  "PF2E.Platform.Sheet.FocusManualMaxTitle": [
    "Изменение максимума включает ручной режим (не более 3)",
    "Changing the maximum enables manual mode (up to 3)",
  ],
  "PF2E.Platform.Sheet.FocusAutoTitle": [
    "Вернуть автоматический расчёт по заклинаниям фокусировки",
    "Restore the automatic calculation from focus spells",
  ],
  "PF2E.Platform.Sheet.NoSpellcastingSets": [
    "Наборов заклинаний нет. Добавьте набор, чтобы рассчитать атаку и DC.",
    "No spellcasting sets. Add a set to calculate spell attack and DC.",
  ],
  "PF2E.Platform.Sheet.SpellsOutsideSets": [
    "Заклинания вне наборов",
    "Spells Outside Sets",
  ],
  "PF2E.Platform.Sheet.SpellCountShort": ["{count} шт.", "{count} entries"],
  "PF2E.Platform.Sheet.AddManualSpell": [
    "+ Добавить заклинание вручную",
    "+ Add Spell Manually",
  ],
  "PF2E.Platform.Sheet.NoManualSpells": [
    "Ручных заклинаний нет.",
    "No manually added spells.",
  ],
  "PF2E.Platform.Sheet.CastOrChat": [
    "Сотворить / отправить в чат",
    "Cast / send to chat",
  ],
  "PF2E.Platform.Sheet.Prepared": ["Подготовлено", "Prepared"],
  "PF2E.Platform.Sheet.NotPrepared": ["Не подготовлено", "Not prepared"],
  "PF2E.Platform.Sheet.EditSpell": ["Изменить заклинание", "Edit Spell"],
  "PF2E.Platform.Sheet.NewSpell": ["Новое заклинание", "New Spell"],
  "PF2E.Platform.Sheet.Cast": ["Сотворить", "Cast"],
  "PF2E.Platform.Sheet.CastCantripFocus": [
    "Сотворить заговор (не тратит фокус)",
    "Cast cantrip (no Focus Point)",
  ],
  "PF2E.Platform.Sheet.CastFocus": [
    "Сотворить (тратит 1 очко фокуса)",
    "Cast (spends 1 Focus Point)",
  ],
  "PF2E.Platform.Sheet.NoFocusPoints": [
    "Нет очков фокуса",
    "No Focus Points",
  ],
  "PF2E.Platform.Sheet.CastCantripSlots": [
    "Сотворить заговор (не тратит ячейки)",
    "Cast cantrip (no spell slot)",
  ],
  "PF2E.Platform.Sheet.CastSpell": [
    "Сотворить заклинание",
    "Cast spell",
  ],
  "PF2E.Platform.Sheet.NoSpellSlots": [
    "Нет свободных ячеек этого круга",
    "No available slots of this rank",
  ],
  "PF2E.Platform.Sheet.AttackMacroName": [
    "{name} (атака)",
    "{name} (attack)",
  ],
  "PF2E.Platform.Sheet.SendSpellCard": [
    "Отправить карточку заклинания в чат",
    "Send the spell card to chat",
  ],
  "PF2E.Platform.Sheet.ShowDescription": [
    "Показать или скрыть описание",
    "Show or hide the description",
  ],
  "PF2E.Platform.Sheet.ShareChat": [
    "Поделиться описанием в чате",
    "Share in chat",
  ],
  "PF2E.Platform.Sheet.SpellAttackRoll": [
    "Бросок атаки заклинанием",
    "Spell attack roll",
  ],
  "PF2E.Platform.Sheet.ToSlot": ["→ в ячейку", "→ to slot"],
  "PF2E.Platform.Sheet.DeleteSpell": [
    "Удалить заклинание",
    "Delete spell",
  ],
  "PF2E.Platform.Sheet.NoDescription": [
    "Описание отсутствует.",
    "No description.",
  ],
  "PF2E.Platform.Sheet.TargetSetTitle": [
    "Сделать набор целевым для перетаскивания заклинаний",
    "Make this set the drop target for spells",
  ],
  "PF2E.Platform.Sheet.FocusPoolShort": [
    "единый пул фокуса",
    "shared focus pool",
  ],
  "PF2E.Platform.Sheet.BySlots": ["по слотам", "by slots"],
  "PF2E.Platform.Sheet.Slots": ["ячейки", "slots"],
  "PF2E.Platform.Sheet.SpellAttackModifier": [
    "Модификатор атаки заклинаний",
    "Spell attack modifier",
  ],
  "PF2E.Platform.Sheet.SpellAttack": ["Атака {value}", "Attack {value}"],
  "PF2E.Platform.Sheet.SpellDC": [
    "Класс сложности заклинаний",
    "Spell save DC",
  ],
  "PF2E.Platform.Sheet.Focus": ["Фокус", "Focus"],
  "PF2E.Platform.Sheet.PreparationBook": ["Книга подготовки", "Preparation Book"],
  "PF2E.Platform.Sheet.PreparationBookTitle": [
    "Книга подготовки: перетащите заклинание в пустую ячейку",
    "Preparation book: drag a spell into an empty slot",
  ],
  "PF2E.Platform.Sheet.Prep": ["📖 Подгот.", "📖 Prep"],
  "PF2E.Platform.Sheet.DeleteSet": [
    "Удалить набор заклинаний",
    "Delete spellcasting set",
  ],
  "PF2E.Platform.Sheet.FocusSetHint": [
    "Заклинания этого набора тратят общий пул фокуса",
    "Spells in this set spend the shared focus pool",
  ],
  "PF2E.Platform.Sheet.FocusSetUsesPool": [
    "Заклинания набора используют общий пул фокуса",
    "Spells in the set use the shared focus pool",
  ],
  "PF2E.Platform.Sheet.RankAboveLevel": [
    "Ранг выше максимального для уровня {level}",
    "Rank above the maximum for level {level}",
  ],
  "PF2E.Platform.Sheet.RemoveRank": ["Убрать ранг", "Remove rank"],
  "PF2E.Platform.Sheet.CurrentSlots": ["Текущие ячейки", "Current slots"],
  "PF2E.Platform.Sheet.CurrentSlotsAria": [
    "Текущие ячейки {rank}",
    "Current slots {rank}",
  ],
  "PF2E.Platform.Sheet.MaxSlots": ["Максимум ячеек", "Maximum slots"],
  "PF2E.Platform.Sheet.MaxSlotsAria": [
    "Максимум ячеек {rank}",
    "Maximum slots {rank}",
  ],
  "PF2E.Platform.Sheet.RefreshSlots": [
    "Обновить: восстановить все ячейки",
    "Refresh: restore all slots",
  ],
  "PF2E.Platform.Sheet.RefreshSlotsAria": [
    "Обновить ячейки",
    "Refresh slots",
  ],
  "PF2E.Platform.Sheet.NoSlotRanks": [
    "Ранги ячеек не добавлены.",
    "No spell slot ranks added.",
  ],
  "PF2E.Platform.Sheet.RankUnavailable": [
    " · недоступен (ур. {level})",
    " · unavailable (lvl {level})",
  ],
  "PF2E.Platform.Sheet.AddSlotRank": ["+ Ранг ячеек", "+ Slot Rank"],
  "PF2E.Platform.Sheet.DropSpellsSet": [
    "Перетащите заклинания из компендиума в этот набор.",
    "Drag spells from the compendium into this set.",
  ],
  "PF2E.Platform.Sheet.DropSpellSet": [
    "Перетащите заклинание из компендиума в этот набор.",
    "Drag a spell from the compendium into this set.",
  ],
  "PF2E.Platform.Sheet.CantripsFree": [
    "Заговоры · без ячеек, неограниченно",
    "Cantrips · no slots, unlimited",
  ],
  "PF2E.Platform.Sheet.SlotCountTitle": [
    "Количество ячеек этого ранга",
    "Number of slots of this rank",
  ],
  "PF2E.Platform.Sheet.SlotsLabel": ["Слотов", "Slots"],
  "PF2E.Platform.Sheet.SlotCountAria": [
    "Количество ячеек · {rank}",
    "Number of slots · {rank}",
  ],
  "PF2E.Platform.Sheet.SlotsCount": [
    "{value} / {max} ячеек",
    "{value} / {max} slots",
  ],
  "PF2E.Platform.Sheet.SlotsUnset": [
    "ячейки не заданы",
    "slots not set",
  ],
  "PF2E.Platform.Sheet.Spent": ["истрачено", "spent"],
  "PF2E.Platform.Sheet.Ready": ["подготовлено", "prepared"],
  "PF2E.Platform.Sheet.CastPrepared": [
    "Сотворить подготовленное заклинание",
    "Cast prepared spell",
  ],
  "PF2E.Platform.Sheet.ClearSlot": ["Очистить ячейку", "Clear slot"],
  "PF2E.Platform.Sheet.EmptyPreparedSlot": [
    "Пустая ячейка — перетащите сюда заклинание {rank}",
    "Empty slot — drag a {rank} spell here",
  ],
  "PF2E.Platform.Sheet.NoSpellsRank": [
    "Заклинаний этого круга нет.",
    "No spells of this rank.",
  ],
  "PF2E.Platform.Sheet.SpellRankCantrip": ["Чары", "Cantrip"],
  "PF2E.Platform.Sheet.SpellRank1": ["1-й круг", "Rank 1"],
  "PF2E.Platform.Sheet.SpellRank2": ["2-й круг", "Rank 2"],
  "PF2E.Platform.Sheet.SpellRank3": ["3-й круг", "Rank 3"],
  "PF2E.Platform.Sheet.SpellRank4": ["4-й круг", "Rank 4"],
  "PF2E.Platform.Sheet.SpellRank5": ["5-й круг", "Rank 5"],
  "PF2E.Platform.Sheet.SpellRank6": ["6-й круг", "Rank 6"],
  "PF2E.Platform.Sheet.SpellRank7": ["7-й круг", "Rank 7"],
  "PF2E.Platform.Sheet.SpellRank8": ["8-й круг", "Rank 8"],
  "PF2E.Platform.Sheet.SpellRank9": ["9-й круг", "Rank 9"],
  "PF2E.Platform.Sheet.SpellRank10": ["10-й круг", "Rank 10"],
  "PF2E.Platform.Sheet.SpellRankDynamic": [
    "{rank}-й круг",
    "Rank {rank}",
  ],
  "PF2E.Platform.Sheet.SpellActions": [
    "Действия: {actions}",
    "Actions: {actions}",
  ],
  "PF2E.Platform.Sheet.SpellAttackLine": [
    "Атака {value}",
    "Attack {value}",
  ],
  "PF2E.Platform.Sheet.TraitsLine": ["Черты: {traits}", "Traits: {traits}"],
  "PF2E.Platform.Sheet.FeatLevelSuffix": [" (ур. {level})", " (lvl {level})"],
  "PF2E.Platform.Sheet.HandsShort": ["{count} рук.", "{count} hands."],
  "PF2E.Platform.Sheet.SpellAttackSuffix": [
    "— атака заклинанием",
    "— spell attack",
  ],

  // spellcasting option sets
  "PF2E.Platform.Sheet.SpellcastingTypePrepared": [
    "Подготовленные",
    "Prepared",
  ],
  "PF2E.Platform.Sheet.SpellcastingTypeSpontaneous": [
    "Спонтанные",
    "Spontaneous",
  ],
  "PF2E.Platform.Sheet.SpellcastingTypeInnate": [
    "Врождённые",
    "Innate",
  ],
  "PF2E.Platform.Sheet.SpellcastingTypeFocus": [
    "Фокусировка",
    "Focus",
  ],
  "PF2E.Platform.Sheet.SpellcastingModeAttack": [
    "Модификатор атаки заклинаний",
    "Spell attack modifier",
  ],
  "PF2E.Platform.Sheet.SpellcastingModeClassDC": [
    "DC Класса",
    "Class DC",
  ],
  "PF2E.Platform.Sheet.TraditionArcane": ["Арканный", "Arcane"],
  "PF2E.Platform.Sheet.TraditionDivine": ["Сакральный", "Divine"],
  "PF2E.Platform.Sheet.TraditionOccult": ["Оккультный", "Occult"],
  "PF2E.Platform.Sheet.TraditionPrimal": ["Природный", "Primal"],

  // feats
  "PF2E.Platform.Sheet.Feats": ["Черты", "Feats"],
  "PF2E.Platform.Sheet.FeatsHint": [
    "Уровень {level} · перетащите черту из компендиума в слот",
    "Level {level} · drag a feat from the compendium into a slot",
  ],
  "PF2E.Platform.Sheet.AddFeat": ["+ Добавить черту", "+ Add Feat"],
  "PF2E.Platform.Sheet.ClassFeatures": [
    "✨ Особенности класса",
    "✨ Class Features",
  ],
  "PF2E.Platform.Sheet.NoClassFeatures": [
    "Класс не выбран или у класса пока нет особенностей.",
    "No class selected, or the class has no features yet.",
  ],
  "PF2E.Platform.Sheet.NoSlots": ["нет слотов", "no slots"],
  "PF2E.Platform.Sheet.SlotsLocked": [
    "На {level} уровне слоты этой группы ещё не открыты.",
    "This slot group is not unlocked at level {level} yet.",
  ],
  "PF2E.Platform.Sheet.FeatLevelShort": ["ур. {level}", "lvl {level}"],
  "PF2E.Platform.Sheet.EmptyFeatSlot": [
    "Пустой слот · перетащите черту",
    "Empty slot · drag a feat here",
  ],
  "PF2E.Platform.Sheet.FreeSlot": ["Освободить", "Clear"],
  "PF2E.Platform.Sheet.FreeSlotTitle": [
    "Освободить слот",
    "Clear slot",
  ],
  "PF2E.Platform.Sheet.FillSlot": ["+ Заполнить", "+ Fill"],
  "PF2E.Platform.Sheet.NoFeatsDrop": [
    "Нет черт. Перетащите сюда из компендиума.",
    "No feats. Drag one here from the compendium.",
  ],
  "PF2E.Platform.Sheet.EditFeat": ["Изменить черту", "Edit Feat"],
  "PF2E.Platform.Sheet.NewFeat": ["Новая черта", "New Feat"],
  "PF2E.Platform.Sheet.DeleteFeat": ["Удалить черту", "Delete Feat"],
  "PF2E.Platform.Sheet.DeleteFeatMessage": [
    'Убрать "{name}" из листа? Слот освободится, фит будет удалён.',
    'Remove "{name}" from the sheet? The slot will be freed and the feat deleted.',
  ],
  "PF2E.Platform.Sheet.FeatAncestry": [
    "Способности родословной",
    "Ancestry Feats",
  ],
  "PF2E.Platform.Sheet.FeatClass": [
    "Способности класса",
    "Class Feats",
  ],
  "PF2E.Platform.Sheet.FeatSkill": [
    "Способности навыков",
    "Skill Feats",
  ],
  "PF2E.Platform.Sheet.FeatGeneral": [
    "Общие способности",
    "General Feats",
  ],
  "PF2E.Platform.Sheet.FeatHeritage": ["Наследие", "Heritage"],
  "PF2E.Platform.Sheet.FeatBonus": [
    "Бонусные способности",
    "Bonus Feats",
  ],
  "PF2E.Platform.Sheet.FeatSectionAncestry": [
    "Родословная",
    "Ancestry",
  ],
  "PF2E.Platform.Sheet.FeatSectionHeritage": [
    "Наследие",
    "Heritage",
  ],
  "PF2E.Platform.Sheet.FeatSectionClass": ["Класс", "Class"],
  "PF2E.Platform.Sheet.FeatSectionSkill": ["Навык", "Skill"],
  "PF2E.Platform.Sheet.FeatSectionGeneral": ["Общие", "General"],
  "PF2E.Platform.Sheet.FeatSectionBonus": ["Бонусные", "Bonus"],

  // skills
  "PF2E.Platform.Sheet.AttacksAndDefense": [
    "Атаки и защита",
    "Attacks and Defense",
  ],
  "PF2E.Platform.Sheet.Proficiency": ["Владение", "Proficiency"],
  "PF2E.Platform.Sheet.AttackProficiency": ["Атаки", "Attacks"],
  "PF2E.Platform.Sheet.DefenseProficiency": ["Защита", "Defense"],
  "PF2E.Platform.Sheet.WeaponSimple": ["Простое", "Simple"],
  "PF2E.Platform.Sheet.WeaponMartial": ["Воинское", "Martial"],
  "PF2E.Platform.Sheet.WeaponAdvanced": ["Экзотическое", "Advanced"],
  "PF2E.Platform.Sheet.WeaponUnarmed": ["Без оружия", "Unarmed"],
  "PF2E.Platform.Sheet.ArmorUnarmoredShort": ["Без брони", "Unarmored"],
  "PF2E.Platform.Sheet.ArmorLightShort": ["Лёгкая", "Light"],
  "PF2E.Platform.Sheet.ArmorMediumShort": ["Средняя", "Medium"],
  "PF2E.Platform.Sheet.ArmorHeavyShort": ["Тяжёлая", "Heavy"],
  "PF2E.Platform.Sheet.EditLore": ["Изменить знание", "Edit Lore"],
  "PF2E.Platform.Sheet.NewLore": ["Новое знание", "New Lore"],
  "PF2E.Platform.Sheet.CheckTitle": ["Проверка: {name}", "Check: {name}"],
  "PF2E.Platform.Sheet.SecretCheckTitle": [
    "Тайная проверка: {name}",
    "Secret check: {name}",
  ],
  "PF2E.Platform.Sheet.SecretSuffixText": ["(тайно)", "(secret)"],

  // effects
  "PF2E.Platform.Sheet.Conditions": ["Состояния", "Conditions"],
  "PF2E.Platform.Sheet.ActiveCount": ["{count} активно", "{count} active"],
  "PF2E.Platform.Sheet.Add": ["+ Добавить", "+ Add"],
  "PF2E.Platform.Sheet.NoConditions": [
    "Активных состояний нет.",
    "No active conditions.",
  ],
  "PF2E.Platform.Sheet.Condition": ["Состояние", "Condition"],
  "PF2E.Platform.Sheet.RemoveCondition": [
    "Снять состояние",
    "Remove condition",
  ],
  "PF2E.Platform.Sheet.Effects": ["Эффекты", "Effects"],
  "PF2E.Platform.Sheet.EffectCount": ["{count} шт.", "{count} entries"],
  "PF2E.Platform.Sheet.AddEffect": ["+ Добавить эффект", "+ Add Effect"],
  "PF2E.Platform.Sheet.NoEffects": ["Эффектов нет.", "No effects."],
  "PF2E.Platform.Sheet.EditEffect": ["Изменить эффект", "Edit Effect"],
  "PF2E.Platform.Sheet.NewEffect": ["Новый эффект", "New Effect"],
  "PF2E.Platform.Sheet.ActiveEffects": [
    "Активные эффекты",
    "Active Effects",
  ],
  "PF2E.Platform.Sheet.NoActiveEffects": [
    "Нет активных эффектов с длительностью.",
    "No active effects with a duration.",
  ],

  // effect duration (11.2)
  "PF2E.Platform.Effect.Applied": [
    "Эффект наложен: {name}",
    "Effect applied: {name}",
  ],
  "PF2E.Platform.Effect.AppliedToToken": [
    'Эффект "{effect}" наложен на {target}.',
    'Effect "{effect}" applied to {target}.',
  ],
  "PF2E.Platform.Effect.Removed": [
    "Эффект снят: {name}",
    "Effect removed: {name}",
  ],
  "PF2E.Platform.Effect.RoundsBadge": ["{count} р.", "{count} r"],
  "PF2E.Platform.Effect.Expired": [
    "Истёк эффект: {effect} ({actor})",
    "Effect expired: {effect} ({actor})",
  ],
  "PF2E.Platform.Effect.NoToken": [
    "Перетащите эффект на токен.",
    "Drop the effect onto a token.",
  ],
  "PF2E.Platform.Effect.RemoveFailed": [
    "Не удалось снять эффект.",
    "Failed to remove the effect.",
  ],
  "PF2E.Platform.Effect.ApplyFailed": [
    "Не удалось наложить эффект.",
    "Failed to apply the effect.",
  ],

  // --------------------------------------------------- surfaces, auras & ruler
  "PF2E.Platform.Surface.HazardTitle": [
    "Опасная местность",
    "Hazardous terrain",
  ],
  "PF2E.Platform.Surface.HazardBody": [
    "{name} спровоцировал {type} урон.",
    "{name} triggered {type} damage.",
  ],
  "PF2E.Platform.Surface.HazardUnnamed": ["Токен", "A token"],
  "PF2E.Platform.Surface.HazardStartOfTurn": [
    "Начало хода в опасной местности",
    "Start of turn in hazardous terrain",
  ],
  "PF2E.Platform.Surface.TerrainSurcharge": [
    "{name} движется по труднопроходимой местности (+{extra} фт.).",
    "{name} moves through difficult terrain (+{extra} ft).",
  ],
  "PF2E.Platform.Surface.HazardDamage": [
    "{name} получает {damage} урона ({type}) от опасной местности.",
    "{name} takes {damage} {type} damage from hazardous terrain.",
  ],
  "PF2E.Platform.Ruler.Distance": ["{feet} фт.", "{feet} ft"],
  "PF2E.Platform.Ruler.Cells": [" ({count} кл.)", " ({count} cells)"],
  "PF2E.Platform.Ruler.TerrainSuffix": [
    " (+{extra} фт. рельеф)",
    " (+{extra} ft terrain)",
  ],
  "PF2E.Platform.Aura.ActiveTitle": ["Активные ауры", "Active Auras"],
  "PF2E.Platform.Aura.ActiveCount": [
    "{count} действует на токен",
    "{count} affecting this token",
  ],
  "PF2E.Platform.Aura.None": [
    "На персонажа не действует ни одна аура.",
    "No aura currently affects this character.",
  ],
  "PF2E.Platform.Aura.Aura": ["Аура", "Aura"],
  "PF2E.Platform.Aura.Source": ["от {source}", "from {source}"],
  "PF2E.Platform.Aura.UnknownSource": [
    "неизвестного источника",
    "an unknown source",
  ],
  "PF2E.Platform.Aura.Allies": ["союзники", "allies"],
  "PF2E.Platform.Aura.Enemies": ["враги", "enemies"],
  "PF2E.Platform.Aura.All": ["все", "all"],

  // editing modals
  "PF2E.Platform.Sheet.SelectType": [
    "— выберите тип —",
    "— choose a type —",
  ],
  "PF2E.Platform.Sheet.Value": ["Значение", "Value"],
  "PF2E.Platform.Sheet.Exceptions": ["Исключения", "Exceptions"],
  "PF2E.Platform.Sheet.ExceptionsPlaceholder": [
    "например: cold-iron",
    "e.g. cold-iron",
  ],
  "PF2E.Platform.Sheet.DoubleVs": ["Двойное против", "Double against"],
  "PF2E.Platform.Sheet.DoubleVsPlaceholder": [
    "например: fire",
    "e.g. fire",
  ],
  "PF2E.Platform.Sheet.NoEntries": [
    "Записей пока нет.",
    "No entries yet.",
  ],
  "PF2E.Platform.Sheet.Cancel": ["Отмена", "Cancel"],
  "PF2E.Platform.Sheet.Save": ["Сохранить", "Save"],
  "PF2E.Platform.Sheet.Create": ["Создать", "Create"],
  "PF2E.Platform.Sheet.SearchLanguage": [
    "Поиск языка…",
    "Search languages…",
  ],
  "PF2E.Platform.Sheet.SearchLanguageAria": [
    "Поиск языка",
    "Search languages",
  ],
  "PF2E.Platform.Sheet.LanguageSelectedCount": [
    "Выбрано: {count} / {total}",
    "Selected: {count} / {total}",
  ],
  "PF2E.Platform.Sheet.AvailableLanguages": [
    "Доступные языки",
    "Available languages",
  ],
  "PF2E.Platform.Sheet.RarityCommon": ["общий", "common"],
  "PF2E.Platform.Sheet.RarityUncommon": ["необыч.", "uncommon"],
  "PF2E.Platform.Sheet.RarityRare": ["редкий", "rare"],
  "PF2E.Platform.Sheet.RaritySecret": ["тайный", "secret"],
  "PF2E.Platform.Sheet.AdditionalDetails": [
    "Дополнительные сведения",
    "Additional details",
  ],
  "PF2E.Platform.Sheet.LanguagesPlaceholder": [
    "Языки, полученные от предыстории, классовых способностей…",
    "Languages granted by the background, class feats…",
  ],
  "PF2E.Platform.Sheet.CharacterAttributes": [
    "Атрибуты персонажа",
    "Character Attributes",
  ],
  "PF2E.Platform.Sheet.ModShort": ["мод.", "mod."],
  "PF2E.Platform.Sheet.PureModifierTitle": [
    "Чистый модификатор характеристики (PF2e Remastered)",
    "Raw ability modifier (PF2e Remastered)",
  ],
  "PF2E.Platform.Sheet.NewSpellcastingSet": [
    "Новый набор заклинаний",
    "New Spellcasting Set",
  ],
  "PF2E.Platform.Sheet.NameOptional": [
    "Название (необязательно)",
    "Name (optional)",
  ],
  "PF2E.Platform.Sheet.SpellcastingProfMode": ["Мастерство", "Proficiency"],
  "PF2E.Platform.Sheet.FocusSetModeHint": [
    "Набор фокусировки использует общий пул фокуса, а не мастерство атаки/DC",
    "A focus set uses the shared focus pool instead of attack/DC proficiency",
  ],
  "PF2E.Platform.Sheet.MagicTradition": [
    "Магический обычай (традиция)",
    "Magical Tradition",
  ],
  "PF2E.Platform.Sheet.KeyAbility": ["Ключевой атрибут", "Key Ability"],
  "PF2E.Platform.Sheet.NewRecord": ["Новая запись", "New Entry"],
  "PF2E.Platform.Sheet.FillField": [
    "Заполните поле «{field}».",
    "Fill in the “{field}” field.",
  ],

  // entry editor field labels
  "PF2E.Platform.Sheet.FieldName": ["Название", "Name"],
  "PF2E.Platform.Sheet.FieldType": ["Тип", "Type"],
  "PF2E.Platform.Sheet.FieldCarried": ["Ношение", "Carried"],
  "PF2E.Platform.Sheet.FieldQuantity": ["Количество", "Quantity"],
  "PF2E.Platform.Sheet.FieldBulk": [
    "Масса (L / число)",
    "Bulk (L / number)",
  ],
  "PF2E.Platform.Sheet.FieldArmorCategory": [
    "Категория брони",
    "Armor category",
  ],
  "PF2E.Platform.Sheet.FieldAcBonus": [
    "Бонус КБ брони",
    "Armor AC bonus",
  ],
  "PF2E.Platform.Sheet.FieldDexCap": [
    "Лимит ЛВК (пусто = нет)",
    "DEX cap (empty = none)",
  ],
  "PF2E.Platform.Sheet.FieldWeaponCategory": [
    "Категория оружия",
    "Weapon category",
  ],
  "PF2E.Platform.Sheet.FieldWeaponDamage": [
    "Урон оружия",
    "Weapon damage",
  ],
  "PF2E.Platform.Sheet.FieldDamageType": ["Тип урона", "Damage type"],
  "PF2E.Platform.Sheet.FieldTraits": ["Черты", "Traits"],
  "PF2E.Platform.Sheet.FieldAttackName": [
    "Название атаки",
    "Attack name",
  ],
  "PF2E.Platform.Sheet.FieldAttackBonus": [
    "Бонус атаки",
    "Attack bonus",
  ],
  "PF2E.Platform.Sheet.FieldDamage": ["Урон", "Damage"],
  "PF2E.Platform.Sheet.FieldSection": ["Раздел", "Section"],
  "PF2E.Platform.Sheet.FieldCost": ["Стоимость", "Cost"],
  "PF2E.Platform.Sheet.FieldDescription": ["Описание", "Description"],
  "PF2E.Platform.Sheet.FieldSpellRank": ["Круг", "Rank"],
  "PF2E.Platform.Sheet.FieldTradition": ["Традиция", "Tradition"],
  "PF2E.Platform.Sheet.FieldLevel": ["Уровень", "Level"],
  "PF2E.Platform.Sheet.FieldLoreName": [
    "Название знания",
    "Lore name",
  ],
  "PF2E.Platform.Sheet.FieldProficiency": ["Владение", "Proficiency"],
  "PF2E.Platform.Sheet.ItemTypeWeapon": ["Оружие", "Weapon"],
  "PF2E.Platform.Sheet.ItemTypeArmor": ["Броня", "Armor"],
  "PF2E.Platform.Sheet.ItemTypeEquipment": ["Снаряжение", "Equipment"],
  "PF2E.Platform.Sheet.ItemTypeConsumable": ["Расходник", "Consumable"],
  "PF2E.Platform.Sheet.ItemTypeTreasure": ["Сокровище", "Treasure"],
  "PF2E.Platform.Sheet.ItemTypeMisc": ["Прочее", "Miscellaneous"],

  // attribute builder
  "PF2E.Platform.Sheet.BuilderTitle": [
    "Построение характеристик",
    "Ability Builder",
  ],
  "PF2E.Platform.Sheet.Apply": ["Применить", "Apply"],
  "PF2E.Platform.Sheet.NotSelected": ["не выбрано", "not selected"],
  "PF2E.Platform.Sheet.KeyLabel": ["ключевой", "key"],
  "PF2E.Platform.Sheet.KeyAbilityTitle": [
    "Ключевой атрибут: {name}",
    "Key ability: {name}",
  ],
  "PF2E.Platform.Sheet.ClassDocMissing": [
    "Документ класса не загружен.",
    "The class document is not loaded.",
  ],
  "PF2E.Platform.Sheet.FreeBoostsTitle": [
    "Свободные повышения",
    "Free ability boosts",
  ],
  "PF2E.Platform.Sheet.FlawTitle": ["Недостаток: {name}", "Flaw: {name}"],
  "PF2E.Platform.Sheet.Fixed": ["фиксированный", "fixed"],
  "PF2E.Platform.Sheet.BoostTitle": [
    "Повышение: {name}",
    "Ability boost: {name}",
  ],
  "PF2E.Platform.Sheet.FixedF": ["фиксированное", "fixed"],
  "PF2E.Platform.Sheet.ChooseSource": [
    "Выберите источник на вкладке «Основа» или дождитесь загрузки документа.",
    "Choose a source in the Main tab or wait for the document to load.",
  ],
  "PF2E.Platform.Sheet.BoostsAndFlaws": [
    "Повышения и недостатки",
    "Ability Boosts and Flaws",
  ],
  "PF2E.Platform.Sheet.BuilderHint": [
    "Сетка повышений основана на выбранных родословной, предыстории и классе. На 1, 5, 10, 15 и 20 уровнях доступны четыре свободных повышения.",
    "The boost grid is based on the selected ancestry, background and class. Four free boosts are available at levels 1, 5, 10, 15 and 20.",
  ],
  "PF2E.Platform.Sheet.ManualInput": ["Ручной ввод", "Manual input"],
  "PF2E.Platform.Sheet.LoadingSourceDocs": [
    "Загрузка документов источников…",
    "Loading source documents…",
  ],
  "PF2E.Platform.Sheet.Source": ["Источник", "Source"],
  "PF2E.Platform.Sheet.LevelRow": ["{level} уровень", "Level {level}"],
  "PF2E.Platform.Sheet.FreeBoostsShort": [
    "свободные повышения",
    "free boosts",
  ],
  "PF2E.Platform.Sheet.RemainingBoosts": [
    "Осталось повышений",
    "Remaining boosts",
  ],
  "PF2E.Platform.Sheet.AvailableFrom": [
    "Доступно с {level} уровня",
    "Available from level {level}",
  ],
  "PF2E.Platform.Sheet.BoostAtLevel": [
    "Повышение на {level} уровне: {name}",
    "Ability boost at level {level}: {name}",
  ],
  "PF2E.Platform.Sheet.FinalModifiers": [
    "Итоговые модификаторы",
    "Final Modifiers",
  ],
  "PF2E.Platform.Sheet.ManualEntry": [
    "ручной ввод",
    "manual entry",
  ],
  "PF2E.Platform.Sheet.FromGrid": [
    "из сетки повышений",
    "from the boost grid",
  ],
  "PF2E.Platform.Sheet.AbilityModifierAria": [
    "Модификатор {name}",
    "{name} modifier",
  ],

  // item sheet modal
  "PF2E.Platform.Sheet.RuleActiveEffectLike": [
    "Изменение эффекта",
    "Active Effect Like",
  ],
  "PF2E.Platform.Sheet.RuleAdjustModifier": [
    "Корректировка модификатора",
    "Adjust Modifier",
  ],
  "PF2E.Platform.Sheet.RuleAdjustStrike": [
    "Корректировка удара",
    "Adjust Strike",
  ],
  "PF2E.Platform.Sheet.RuleChoiceSet": ["Набор выбора", "Choice Set"],
  "PF2E.Platform.Sheet.RuleDamageDice": ["Кости урона", "Damage Dice"],
  "PF2E.Platform.ChoiceSet.Title": ["Выбор варианта", "Choose an Option"],
  "PF2E.Platform.ChoiceSet.DefaultPrompt": [
    "Выберите вариант для этого правила.",
    "Choose an option for this rule.",
  ],
  "PF2E.Platform.ChoiceSet.Hint": [
    "Выбор сохранится в настройках правил персонажа и активирует связанную опцию проверки.",
    "The choice is saved in the character's rules selections and activates the linked roll option.",
  ],
  "PF2E.Platform.ChoiceSet.Select": ["Выбрать", "Select"],
  "PF2E.Platform.ChoiceSet.Cancel": ["Отмена", "Cancel"],
  "PF2E.Platform.Sheet.BonusDamage": ["Бонусный урон", "Bonus Damage"],
  "PF2E.Platform.Sheet.BonusDamageDice": [
    "Дополнительные кости урона: {dice}",
    "Bonus damage dice: {dice}",
  ],
  "PF2E.Platform.Sheet.RuleFlatModifier": [
    "Плоский модификатор",
    "Flat Modifier",
  ],
  "PF2E.Platform.Sheet.RuleGrantItem": ["Выдаёт предмет", "Grant Item"],
  "PF2E.Platform.Sheet.RuleItemAlteration": [
    "Изменение предмета",
    "Item Alteration",
  ],
  "PF2E.Platform.Sheet.RuleNote": ["Примечание", "Note"],
  "PF2E.Platform.Sheet.RuleRollOption": [
    "Опция проверки",
    "Roll Option",
  ],
  "PF2E.Platform.Sheet.RuleSense": ["Чувство", "Sense"],
  "PF2E.Platform.Sheet.RuleSubstituteRoll": [
    "Замена броска",
    "Substitute Roll",
  ],
  // Phase 11.5: Assurance, Critical Specialization, Battle Form, Heightening.
  "PF2E.Platform.Sheet.Assurance": ["Уверенность", "Assurance"],
  "PF2E.Platform.Sheet.AssuranceTitle": [
    "Уверенность: гарантированный результат {total}",
    "Assurance: guaranteed result {total}",
  ],
  "PF2E.Platform.Sheet.AssuranceChat": [
    "Уверенность · {skill}: {total}",
    "Assurance · {skill}: {total}",
  ],
  "PF2E.Platform.Attack.CritSpec": [
    "Крит. специализация",
    "Critical specialization",
  ],
  "PF2E.Platform.Sheet.BattleForm": ["Боевая форма", "Battle Form"],
  "PF2E.Platform.Sheet.SpellHeightened": [
    "(усилено с {rank} круга)",
    "(heightened from rank {rank})",
  ],
  "PF2E.Platform.Sheet.RuleTokenLight": ["Свет токена", "Token Light"],
  "PF2E.Platform.Sheet.RuleTokenEffectIcon": [
    "Иконка эффекта",
    "Token Effect Icon",
  ],
  "PF2E.Platform.Sheet.RuleFallback": ["Правило", "Rule"],
  "PF2E.Platform.Sheet.Item": ["Предмет", "Item"],
  "PF2E.Platform.Sheet.CloseDialog": ["Закрыть", "Close"],
  "PF2E.Platform.Sheet.EditData": ["✎ Изменить данные", "✎ Edit Data"],
  "PF2E.Platform.Sheet.Untitled": ["Без названия", "Untitled"],
  "PF2E.Platform.Sheet.ItemTypeLower": ["предмет", "item"],
  "PF2E.Platform.Sheet.LevelShortSuffix": [
    " · уровень {level}",
    " · level {level}",
  ],
  "PF2E.Platform.Sheet.Tags": ["Теги", "Tags"],
  "PF2E.Platform.Sheet.NoTags": ["Теги не заданы.", "No tags set."],
  "PF2E.Platform.Sheet.Description": ["Описание", "Description"],
  "PF2E.Platform.Sheet.ItemRules": ["Правила предмета", "Item Rules"],
  "PF2E.Platform.Sheet.NoRules": ["Правила не заданы.", "No rules set."],
  "PF2E.Platform.Sheet.FieldSource": ["Источник", "Source"],
  "PF2E.Platform.Sheet.FieldRarity": ["Редкость", "Rarity"],
  "PF2E.Platform.Sheet.FieldMass": ["Масса", "Bulk"],

  // preparation modal
  "PF2E.Platform.Sheet.PreparationBookAria": [
    "Книга подготовки: {name}",
    "Preparation book: {name}",
  ],
  "PF2E.Platform.Sheet.ClosePreparationBook": [
    "Закрыть книгу подготовки",
    "Close preparation book",
  ],
  "PF2E.Platform.Sheet.PreparationHintEditable": [
    "Перетащите заклинание в пустую ячейку соответствующего ранга на листе персонажа.",
    "Drag a spell into an empty slot of the matching rank on the character sheet.",
  ],
  "PF2E.Platform.Sheet.PreparationHintReadOnly": [
    "Только просмотр: редактирование недоступно.",
    "View only: editing is unavailable.",
  ],
  "PF2E.Platform.Sheet.PreparationMaxRank": [
    "Максимальный ранг для уровня {level}: {maxRank}.",
    "Maximum rank for level {level}: {maxRank}.",
  ],
  "PF2E.Platform.Sheet.PreparationEmpty": [
    "В этот набор ещё не добавлено ни одного заклинания. Перетащите заклинание из компендиума на набор.",
    "No spells have been added to this set yet. Drag a spell from the compendium onto the set.",
  ],
  "PF2E.Platform.Sheet.SpellCount": ["{count} шт.", "{count} entries"],
  "PF2E.Platform.Sheet.SpellAttackLower": [
    "атака {value}",
    "attack {value}",
  ],
  "PF2E.Platform.Sheet.RankLower": ["ранг {rank}", "rank {rank}"],
  "PF2E.Platform.Sheet.SpellbookName": [
    "Набор заклинаний",
    "Spellcasting Set",
  ],

  // compendium select modal
  "PF2E.Platform.Sheet.Select": ["Выбор: {name}", "Select: {name}"],
  "PF2E.Platform.Sheet.SearchByName": [
    "Поиск по названию…",
    "Search by name…",
  ],
  "PF2E.Platform.Sheet.Loading": ["Загрузка…", "Loading…"],
  "PF2E.Platform.Sheet.NothingFound": [
    "Ничего не найдено.",
    "Nothing found.",
  ],
  "PF2E.Platform.Sheet.Choose": ["Выбрать", "Choose"],

  // ---------------------------------------------------------- text editor
  "PF2E.Platform.Editor.Toolbar": ["Форматирование", "Formatting"],
  "PF2E.Platform.Editor.Format": ["Формат", "Format"],
  "PF2E.Platform.Editor.Style": ["Стиль", "Style"],
  "PF2E.Platform.Editor.NormalText": ["Обычный текст", "Normal text"],
  "PF2E.Platform.Editor.Heading1": ["Заголовок 1", "Heading 1"],
  "PF2E.Platform.Editor.Heading2": ["Заголовок 2", "Heading 2"],
  "PF2E.Platform.Editor.Heading3": ["Заголовок 3", "Heading 3"],
  "PF2E.Platform.Editor.Quote": ["Цитата", "Blockquote"],
  "PF2E.Platform.Editor.CodeBlock": ["Блок кода", "Code block"],
  "PF2E.Platform.Editor.Normal": ["Обычный", "Normal"],
  "PF2E.Platform.Editor.Code": ["Код", "Code"],
  "PF2E.Platform.Editor.Bold": ["Жирный", "Bold"],
  "PF2E.Platform.Editor.Italic": ["Курсив", "Italic"],
  "PF2E.Platform.Editor.Color": ["Цвет", "Color"],
  "PF2E.Platform.Editor.TextColor": ["Цвет текста", "Text color"],
  "PF2E.Platform.Editor.BulletedList": [
    "Маркированный список",
    "Bulleted list",
  ],
  "PF2E.Platform.Editor.NumberedList": [
    "Нумерованный список",
    "Numbered list",
  ],
  "PF2E.Platform.Editor.AlignLeft": [
    "Выровнять по левому краю",
    "Align left",
  ],
  "PF2E.Platform.Editor.AlignCenter": [
    "Выровнять по центру",
    "Align center",
  ],
  "PF2E.Platform.Editor.AlignRight": [
    "Выровнять по правому краю",
    "Align right",
  ],
  "PF2E.Platform.Editor.AlignJustify": ["По ширине", "Justify"],
  "PF2E.Platform.Editor.InsertImage": ["Вставить изображение", "Insert image"],
  "PF2E.Platform.Editor.ClearFormatting": [
    "Очистить форматирование",
    "Clear formatting",
  ],
  "PF2E.Platform.Editor.Save": ["💾 Сохранить", "💾 Save"],
  "PF2E.Platform.Editor.Unavailable": [
    "Команда форматирования недоступна.",
    "The formatting command is unavailable.",
  ],

  // ------------------------------------------------------ filter options
  "PF2E.Platform.Option.Rarity.Common": ["Обычный", "Common"],
  "PF2E.Platform.Option.Rarity.Uncommon": ["Необычный", "Uncommon"],
  "PF2E.Platform.Option.Rarity.Rare": ["Редкий", "Rare"],
  "PF2E.Platform.Option.Rarity.Unique": ["Уникальный", "Unique"],
  "PF2E.Platform.Option.ItemType.Ammo": ["Амуниция", "Ammunition"],
  "PF2E.Platform.Option.ItemType.Armor": ["Доспех", "Armor"],
  "PF2E.Platform.Option.ItemType.Weapon": ["Оружие", "Weapon"],
  "PF2E.Platform.Option.ItemType.Consumable": ["Расходуемый", "Consumable"],
  "PF2E.Platform.Option.ItemType.Equipment": ["Снаряжение", "Equipment"],
  "PF2E.Platform.Option.ItemType.Shield": ["Щит", "Shield"],
  "PF2E.Platform.Option.ItemType.Backpack": ["Рюкзак", "Backpack"],
  "PF2E.Platform.Option.ItemType.Kit": ["Набор", "Kit"],
  "PF2E.Platform.Option.ItemType.Treasure": ["Сокровище", "Treasure"],
  "PF2E.Platform.Option.ItemType.Book": ["Книга", "Book"],
  "PF2E.Platform.Option.Armor.Unarmored": ["Без брони", "Unarmored"],
  "PF2E.Platform.Option.Armor.Light": ["Лёгкий", "Light"],
  "PF2E.Platform.Option.Armor.Medium": ["Средний", "Medium"],
  "PF2E.Platform.Option.Armor.Heavy": ["Тяжёлый", "Heavy"],
  "PF2E.Platform.Option.Weapon.Simple": ["Простое", "Simple"],
  "PF2E.Platform.Option.Weapon.Martial": ["Воинское", "Martial"],
  "PF2E.Platform.Option.Weapon.Advanced": ["Продвинутое", "Advanced"],
  "PF2E.Platform.Option.Weapon.Unarmed": ["Безоружное", "Unarmed"],
  "PF2E.Platform.Option.SpellCategory.Spell": ["Заклинание", "Spell"],
  "PF2E.Platform.Option.SpellCategory.Cantrip": ["Чары", "Cantrip"],
  "PF2E.Platform.Option.SpellCategory.Focus": ["Фокус", "Focus"],
  "PF2E.Platform.Option.SpellCategory.Ritual": ["Ритуал", "Ritual"],
  "PF2E.Platform.Option.Tradition.Arcane": ["Арканный", "Arcane"],
  "PF2E.Platform.Option.Tradition.Occult": ["Оккультный", "Occult"],
  "PF2E.Platform.Option.Tradition.Primal": ["Природный", "Primal"],
  "PF2E.Platform.Option.Tradition.Divine": ["Сакральный", "Divine"],
  "PF2E.Platform.Option.Size.Tiny": ["Крошечный", "Tiny"],
  "PF2E.Platform.Option.Size.Small": ["Маленький", "Small"],
  "PF2E.Platform.Option.Size.Medium": ["Средний", "Medium"],
  "PF2E.Platform.Option.Size.Large": ["Большой", "Large"],
  "PF2E.Platform.Option.Size.Huge": ["Огромный", "Huge"],
  "PF2E.Platform.Option.Size.Gargantuan": ["Исполинский", "Gargantuan"],
  "PF2E.Platform.Option.Feat.Class": [
    "Способность класса",
    "Class Feat",
  ],
  "PF2E.Platform.Option.Feat.ClassFeature": [
    "Классовая особенность",
    "Class Feature",
  ],
  "PF2E.Platform.Option.Feat.Skill": [
    "Способность навыка",
    "Skill Feat",
  ],
  "PF2E.Platform.Option.Feat.Ancestry": [
    "Способность родословной",
    "Ancestry Feat",
  ],
  "PF2E.Platform.Option.Feat.AncestryFeature": [
    "Особенность родословной",
    "Ancestry Feature",
  ],
  "PF2E.Platform.Option.Feat.General": [
    "Общая способность",
    "General Feat",
  ],
  "PF2E.Platform.Option.Feat.Bonus": [
    "Бонусная способность",
    "Bonus Feat",
  ],
  "PF2E.Platform.Option.Feat.Calling": ["Призвание", "Calling"],

  // ------------------------------------------ NPC / Hazard statblock (9.2)
  "PF2E.Platform.Npc.SheetTitle": ["Статблок NPC", "NPC statblock"],
  "PF2E.Platform.Npc.NotFoundTitle": ["Статблок не найден", "Statblock not found"],
  "PF2E.Platform.Npc.CloseAria": ["Закрыть статблок", "Close statblock"],
  "PF2E.Platform.Npc.CreatureLevel": ["Существо {level}", "Creature {level}"],
  "PF2E.Platform.Npc.HazardLevel": [
    "Опасность {level} · {kind}",
    "Hazard {level} · {kind}",
  ],
  "PF2E.Platform.Npc.Complex": ["Сложная", "Complex"],
  "PF2E.Platform.Npc.Simple": ["Простая", "Simple"],
  "PF2E.Platform.Npc.Level": ["Уровень", "Level"],
  "PF2E.Platform.Npc.HitPoints": ["Хиты", "Hit Points"],
  "PF2E.Platform.Npc.TempHpShort": ["врем.", "temp"],
  "PF2E.Platform.Npc.Initiative": ["Инициатива", "Initiative"],
  "PF2E.Platform.Npc.Saves": ["Спасброски", "Saving Throws"],
  "PF2E.Platform.Npc.ImportToActors": ["+ В Актёры", "+ Add to Actors"],
  "PF2E.Platform.Npc.ImportToActorsTitle": [
    "Создать актёра в директории Актёров",
    "Create an actor in the Actors directory",
  ],
  "PF2E.Platform.Npc.SensesAndSkills": ["Чувства и навыки", "Senses & Skills"],
  "PF2E.Platform.Npc.SensesAndSkillsHint": [
    "Чувства · Навыки",
    "Senses · Skills",
  ],
  "PF2E.Platform.Npc.Perception": ["Восприятие", "Perception"],
  "PF2E.Platform.Npc.PerceptionTitle": [
    "Бросок восприятия {mod}",
    "Roll Perception {mod}",
  ],
  "PF2E.Platform.Npc.SecretRollTitle": [
    "Тайная проверка (слепой бросок)",
    "Secret check (blind roll)",
  ],
  "PF2E.Platform.Npc.SecretSuffix": ["(тайно)", "(secret)"],
  "PF2E.Platform.Npc.Senses": ["Чувства", "Senses"],
  "PF2E.Platform.Npc.NoSenses": ["—", "—"],
  "PF2E.Platform.Npc.SenseDarkvision": ["Тёмное зрение", "Darkvision"],
  "PF2E.Platform.Npc.SenseGreaterDarkvision": [
    "Улучшенное тёмное зрение",
    "Greater Darkvision",
  ],
  "PF2E.Platform.Npc.SenseLowLight": [
    "Сумеречное зрение",
    "Low-Light Vision",
  ],
  "PF2E.Platform.Npc.SenseScent": ["Нюх", "Scent"],
  "PF2E.Platform.Npc.SenseTremorsense": [
    "Чувство вибрации",
    "Tremorsense",
  ],
  "PF2E.Platform.Npc.SenseEcholocation": ["Эхолокация", "Echolocation"],
  "PF2E.Platform.Npc.SenseTruesight": ["Истинное зрение", "Truesight"],
  "PF2E.Platform.Npc.SenseSeeInvisibility": [
    "Видение невидимого",
    "See Invisibility",
  ],
  "PF2E.Platform.Npc.Languages": ["Языки", "Languages"],
  "PF2E.Platform.Npc.NoLanguages": ["—", "—"],
  "PF2E.Platform.Npc.Skills": ["Навыки", "Skills"],
  "PF2E.Platform.Npc.NoSkills": ["—", "—"],
  "PF2E.Platform.Npc.SkillTitle": [
    "{skill} {mod} — клик для броска, ПКМ для тайной проверки",
    "{skill} {mod} — click to roll, right-click for a secret check",
  ],
  "PF2E.Platform.Npc.Attributes": ["Характеристики", "Attributes"],
  "PF2E.Platform.Npc.Items": ["Предметы", "Items"],
  "PF2E.Platform.Npc.NoItems": ["—", "—"],
  "PF2E.Platform.Npc.InteractionAbilities": [
    "Способности взаимодействия",
    "Interaction Abilities",
  ],
  "PF2E.Platform.Npc.NoInteractionAbilities": [
    "Нет способностей взаимодействия.",
    "No interaction abilities.",
  ],
  "PF2E.Platform.Npc.Defence": ["Защита", "Defence"],
  "PF2E.Platform.Npc.DefenceHint": ["КБ · Спасброски · ИСУ", "AC · Saves · IWR"],
  "PF2E.Platform.Npc.HazardDefence": ["Защита опасности", "Hazard defence"],
  "PF2E.Platform.Npc.AC": ["КБ", "AC"],
  "PF2E.Platform.Npc.Hardness": ["Твёрдость", "Hardness"],
  "PF2E.Platform.Npc.Stealth": ["Скрытность", "Stealth"],
  "PF2E.Platform.Npc.StealthDc": ["КС {dc}", "DC {dc}"],
  "PF2E.Platform.Npc.Immunities": ["Иммунитеты", "Immunities"],
  "PF2E.Platform.Npc.Weaknesses": ["Слабости", "Weaknesses"],
  "PF2E.Platform.Npc.Resistances": ["Сопротивления", "Resistances"],
  "PF2E.Platform.Npc.DefensiveAbilities": [
    "Защитные способности",
    "Defensive Abilities",
  ],
  "PF2E.Platform.Npc.NoDefensiveAbilities": [
    "Нет защитных способностей.",
    "No defensive abilities.",
  ],
  "PF2E.Platform.Npc.AttackAndAbilities": [
    "Атаки и способности",
    "Attacks & Abilities",
  ],
  "PF2E.Platform.Npc.AttackHint": [
    "Удары · Заклинания · Способности",
    "Strikes · Spells · Abilities",
  ],
  "PF2E.Platform.Npc.Speed": ["Скорость", "Speed"],
  "PF2E.Platform.Npc.NoStrikes": ["Нет ударов.", "No strikes."],
  "PF2E.Platform.Npc.Melee": ["Ближний", "Melee"],
  "PF2E.Platform.Npc.Ranged": ["Дальний", "Ranged"],
  "PF2E.Platform.Npc.AttackTitle": ["Атака {mod}", "Attack {mod}"],
  "PF2E.Platform.Npc.FirstAttack": ["(1-я)", "(1st)"],
  "PF2E.Platform.Npc.SecondAttack": ["Вторая атака {mod}", "Second attack {mod}"],
  "PF2E.Platform.Npc.ThirdAttack": ["Третья атака {mod}", "Third attack {mod}"],
  "PF2E.Platform.Npc.AttackSuffix": ["— атака", "— attack"],
  "PF2E.Platform.Npc.NoDamage": ["—", "—"],
  "PF2E.Platform.Npc.DamageTitle": ["Бросок урона: {formula}", "Roll damage: {formula}"],
  "PF2E.Platform.Npc.DamageSuffix": ["— урон", "— damage"],
  "PF2E.Platform.Npc.Spells": ["Заклинания", "Spells"],
  "PF2E.Platform.Npc.SpellDc": ["КС {dc}", "DC {dc}"],
  "PF2E.Platform.Npc.SpellAttack": ["атака {mod}", "attack {mod}"],
  "PF2E.Platform.Npc.Cantrips": ["Чары", "Cantrips"],
  "PF2E.Platform.Npc.Rank": ["Круг {rank}", "Rank {rank}"],
  "PF2E.Platform.Npc.SendSpellTitle": [
    "Отправить {name} в чат",
    "Send {name} to chat",
  ],
  "PF2E.Platform.Npc.OffensiveAbilities": [
    "Наступательные способности",
    "Offensive Abilities",
  ],
  "PF2E.Platform.Npc.NoOffensiveAbilities": [
    "Нет наступательных способностей.",
    "No offensive abilities.",
  ],
  "PF2E.Platform.Npc.SendToChat": ["Отправить в чат", "Send to chat"],
  "PF2E.Platform.Npc.HazardDetails": ["Детали опасности", "Hazard Details"],
  "PF2E.Platform.Npc.HazardHint": [
    "Обезвреживание · Рутина · Сброс",
    "Disable · Routine · Reset",
  ],
  "PF2E.Platform.Npc.TriggerDescription": [
    "Описание срабатывания",
    "Trigger Description",
  ],
  "PF2E.Platform.Npc.Disable": ["Обезвреживание", "Disable"],
  "PF2E.Platform.Npc.Routine": ["Рутина", "Routine"],
  "PF2E.Platform.Npc.Reset": ["Сброс", "Reset"],
  "PF2E.Platform.Npc.Notes": ["Заметки", "Notes"],

  "PF2E.Platform.Directory.Hazard": ["Опасность", "Hazard"],
  "PF2E.Platform.Directory.HazardLevel": ["Опасность {level}", "Hazard {level}"],
  "PF2E.Platform.Directory.DropMonsterHint": [
    "Перетащите карточку Бестиария, чтобы создать актёра.",
    "Drop the Bestiary card to create an actor.",
  ],
  "PF2E.Platform.Directory.MonsterImported": [
    "Запись Бестиария «{name}» добавлена в Актёры.",
    'Bestiary entry "{name}" added to Actors.',
  ],
  "PF2E.Platform.Directory.MonsterImportFailed": [
    "Не удалось импортировать запись Бестиария.",
    "Failed to import the Bestiary entry.",
  ],
});

const dictionaries = Object.create(null);
const loadPromises = Object.create(null);
let currentLanguage = DEFAULT_LANGUAGE;
let flattenedDictionary = null;
let flattenedLanguage = null;
// Step 6.7: monotonically increasing revision observed by `useTranslation`.
let languageRevision = 0;
const languageListeners = new Set();

function emitLanguageChange() {
  languageRevision += 1;
  for (const listener of languageListeners) {
    try {
      listener();
    } catch (error) {
      // A broken subscriber must never prevent the global language change.
    }
  }
}

export function normalizeLanguage(value) {
  return value === "en" ? "en" : "ru";
}

export function getLanguage() {
  return currentLanguage;
}

/** Subscribe to language/dictionary changes for `useSyncExternalStore`. */
export function subscribeLanguage(listener) {
  languageListeners.add(listener);
  return () => {
    languageListeners.delete(listener);
  };
}

export function getLanguageRevision() {
  return languageRevision;
}

export function setLanguage(value) {
  currentLanguage = normalizeLanguage(value);
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = currentLanguage;
  }
  emitLanguageChange();
  return currentLanguage;
}

/**
 * Step 6.7: React hook that re-renders on every language change.
 *
 * `t()` keeps the same signature as the module-level helper, but closes over
 * the current language and the subscription revision. This makes the whole
 * character sheet and every interface component switch language instantly.
 */
export function useTranslation() {
  const revision = useSyncExternalStore(
    subscribeLanguage,
    getLanguageRevision,
    getLanguageRevision,
  );
  const language = currentLanguage;
  return {
    language,
    revision,
    t: (key, fallback) => translate(key, fallback, language),
  };
}

/**
 * Read the persisted RU/EN choice. Used both by the React store and by
 * `main.js` before React mounts, so a reload cannot flash the wrong language.
 */
export function readStoredLanguage() {
  if (typeof window === "undefined" || !window.localStorage) {
    return DEFAULT_LANGUAGE;
  }
  try {
    return normalizeLanguage(
      window.localStorage.getItem(LANGUAGE_STORAGE_KEY) || DEFAULT_LANGUAGE,
    );
  } catch (error) {
    return DEFAULT_LANGUAGE;
  }
}

/** Persist the global language choice for the next launch/reload. */
export function persistLanguage(value) {
  const normalized = normalizeLanguage(value);
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, normalized);
    } catch (error) {
      // Private browsing can reject writes; the in-memory value still works.
    }
  }
  return normalized;
}

/** Recursively flatten nested Foundry dictionaries into dotted keys. */
function flattenDictionary(source, prefix, target) {
  for (const key of Object.keys(source)) {
    const value = source[key];
    if (value === null || value === undefined) {
      continue;
    }
    const path = prefix === "" ? key : prefix + "." + key;
    if (typeof value === "string") {
      target[path] = value;
    } else if (typeof value === "object" && !Array.isArray(value)) {
      flattenDictionary(value, path, target);
    }
  }
  return target;
}

/**
 * Load one dictionary. Results are cached by language; English is resolved
 * synchronously because it uses keys/fallbacks.
 *
 * @param {"ru"|"en"} [language]
 * @returns {Promise<object>}
 */
export function loadTranslations(language) {
  const normalized = normalizeLanguage(language || currentLanguage);
  if (normalized === "en") {
    return Promise.resolve({});
  }
  if (dictionaries[normalized]) {
    return Promise.resolve(dictionaries[normalized]);
  }
  if (loadPromises[normalized]) {
    return loadPromises[normalized];
  }

  loadPromises[normalized] = fetch(
    "/api/i18n?lang=" + encodeURIComponent(normalized),
    { headers: { Accept: "application/json" } },
  )
    .then((response) => {
      if (!response.ok) {
        throw new Error("HTTP " + response.status + " " + response.statusText);
      }
      return response.json();
    })
    .then((payload) => {
      const dictionary =
        payload && typeof payload === "object" && !Array.isArray(payload)
          ? payload
          : {};
      dictionaries[normalized] = dictionary;
      loadPromises[normalized] = null;
      // The dictionary finished loading after the initial render: notify
      // `useTranslation` consumers so translated labels replace fallbacks.
      if (normalized === currentLanguage) {
        emitLanguageChange();
      }
      return dictionary;
    })
    .catch((error) => {
      loadPromises[normalized] = null;
      console.warn("[pf2e] i18n load failed", error);
      return {};
    });

  return loadPromises[normalized];
}

function getFlattenedDictionary(language) {
  const normalized = normalizeLanguage(language);
  if (normalized === "en") {
    return null;
  }
  const dictionary = dictionaries[normalized];
  if (!dictionary) {
    return null;
  }
  if (flattenedLanguage !== normalized || flattenedDictionary === null) {
    flattenedDictionary = flattenDictionary(dictionary, "", Object.create(null));
    flattenedLanguage = normalized;
  }
  return flattenedDictionary;
}

/**
 * Translate a dotted key.
 *
 * @param {string} key
 * @param {string} [fallback] English fallback shown in EN mode or on a miss
 * @returns {string}
 */
export function translate(key, fallback, language) {
  const normalized = normalizeLanguage(language || currentLanguage);
  const normalizedKey = typeof key === "string" ? key : String(key || "");

  // Step 6.8: platform chrome strings live in the local table and are
  // available for both languages, even before `/api/i18n` resolves.
  const local = Object.prototype.hasOwnProperty.call(
    PLATFORM_TRANSLATIONS,
    normalizedKey,
  )
    ? PLATFORM_TRANSLATIONS[normalizedKey]
    : null;
  if (local) {
    return (normalized === "en" ? local[1] : local[0]) || fallback || normalizedKey;
  }

  if (normalized === "en") {
    return fallback || normalizedKey;
  }
  const dictionary = getFlattenedDictionary(normalized);
  if (dictionary && Object.prototype.hasOwnProperty.call(dictionary, normalizedKey)) {
    return dictionary[normalizedKey];
  }
  return fallback || normalizedKey;
}

/**
 * Step 6.8: replace `{name}` placeholders in a translated template.
 *
 * @param {string} template
 * @param {Record<string, string|number>} [values]
 * @returns {string}
 */
export function formatMessage(template, values) {
  const source = typeof template === "string" ? template : String(template || "");
  if (!values) {
    return source;
  }
  return source.replace(/\{(\w+)\}/g, function (match, key) {
    return Object.prototype.hasOwnProperty.call(values, key)
      ? String(values[key])
      : match;
  });
}

/** Short alias used by components: `t("PF2E.SavesHeader")`. */
export function t(key, fallback) {
  return translate(key, fallback, currentLanguage);
}

function traitPascalCase(slug) {
  return String(slug || "")
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function readableTrait(slug) {
  const source = String(slug || "");
  if (/^two-hand(?:-d\d+)?$/i.test(source)) {
    return source.replace(/^two-hand/i, "Two-Hand").replace(/-d(\d+)$/i, " d$1");
  }
  return source
    .replace(/[-_]+/g, " ")
    .replace(/\b([a-z])/g, (letter) => letter.toUpperCase())
    .replace(/\bD(\d+)\b/g, "d$1");
}

/** Translate PF2e trait slugs using the loaded Foundry `pf2e.json` dictionary. */
export function translateTrait(slug, fallback) {
  const source = String(slug || "").trim();
  if (!source) {
    return fallback || "";
  }
  const language = currentLanguage;
  if (language === "en") {
    const parameter = /^(.*?)-(d\d+|\d+|[psb])$/i.exec(source);
    if (parameter) {
      const base = readableTrait(parameter[1]);
      const value = parameter[2];
      if (/^versatile$/i.test(parameter[1])) {
        return base + " (" + value.toUpperCase() + ")";
      }
      if (/^(?:range-increment|range)$/i.test(parameter[1])) {
        return "Range Increment " + value + " ft.";
      }
      if (/^(?:thrown|reach|volley)$/i.test(parameter[1]) && /^\d+$/.test(value)) {
        return base + " " + value + " ft.";
      }
      if (/^(?:capacity|reload)$/i.test(parameter[1]) && /^\d+$/.test(value)) {
        return base + " " + value;
      }
      if (/^(?:two-hand|deadly|fatal)$/i.test(parameter[1]) && /^d\d+$/i.test(value)) {
        return base + " " + value.toLowerCase();
      }
    }
    return readableTrait(source);
  }

  const parameter = /^(.*?)-(d\d+|\d+|[psb])$/i.exec(source);
  let baseSlug = source;
  let suffix = "";
  if (parameter) {
    const base = parameter[1];
    const parameterValue = parameter[2];
    if (/^versatile$/i.test(base)) {
      const direction = { p: "К", s: "Р", b: "Д" }[parameterValue.toLowerCase()];
      baseSlug = base;
      suffix = direction ? " (" + direction + ")" : "";
    } else if (/^(?:range-increment|range)$/i.test(base)) {
      baseSlug = "range-increment";
      suffix = " " + parameterValue + " фт.";
    } else if (/^(?:two-hand|deadly|fatal)$/i.test(base) && /^d\d+$/i.test(parameterValue)) {
      baseSlug = base;
      suffix = " " + parameterValue.toLowerCase();
    } else if (/^(?:thrown|reach|volley|capacity|reload)$/i.test(base) && /^\d+$/.test(parameterValue)) {
      baseSlug = base;
      suffix = " " + parameterValue + " фт.";
      if (baseSlug === "capacity" || baseSlug === "reload") {
        suffix = " " + parameterValue;
      }
    }
  }

  const exactKeySuffix = traitPascalCase(source);
  const baseKeySuffix = traitPascalCase(baseSlug);
  const candidateKeys = suffix
    ? [
        "PF2E.Trait" + baseKeySuffix,
        "PF2E.WeaponTrait" + baseKeySuffix,
        "PF2E.ActionTrait" + baseKeySuffix,
        "PF2E.ArmorTrait" + baseKeySuffix,
        "PF2E.CreatureTrait" + baseKeySuffix,
      ]
    : [
        "PF2E.Trait" + exactKeySuffix,
        "PF2E.WeaponTrait" + exactKeySuffix,
        "PF2E.ActionTrait" + exactKeySuffix,
        "PF2E.ArmorTrait" + exactKeySuffix,
        "PF2E.CreatureTrait" + exactKeySuffix,
      ];
  const dictionary = getFlattenedDictionary("ru");
  for (const key of candidateKeys) {
    if (dictionary && Object.prototype.hasOwnProperty.call(dictionary, key)) {
      return dictionary[key] + suffix;
    }
  }

  const traitFallbacks = {
    "two-hand": "Двуручное",
    deadly: "Смертоносное",
    fatal: "Фатальное",
    "range-increment": "Дистанция",
    thrown: "Метательное",
    reach: "Досягаемость",
    versatile: "Универсальное",
    volley: "Залп",
    capacity: "Ёмкость",
    reload: "Перезарядка",
  };
  const fallbackLabel = fallback || traitFallbacks[baseSlug] || readableTrait(baseSlug);
  return fallbackLabel + suffix;
}

/** Test/debug helper: expose the loaded dictionary without mutating it. */
export function hasDictionary(language) {
  return Boolean(dictionaries[normalizeLanguage(language)]);
}

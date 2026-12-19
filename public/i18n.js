// ============================================================
//  NovaChat: язык интерфейса (i18n.js).
//  Перевод на английский работает без правок остальных файлов:
//  1. T("ключ") возвращает текст для настроек (ru или en).
//  2. Словарь RU_EN и правила RULES переводят уже отрисованный текст:
//     надписи, подсказки (title, placeholder, aria-label), диалоги
//     confirm, alert, prompt и сообщения сервера.
//     За появлением новых элементов следит MutationObserver.
//  Русский текст без перевода попадает в список:
//  в консоли выполни NovaI18n.missing() и пришли результат.
//  Не переводятся: сообщения, имена, названия каналов и групп,
//  юридические документы (/privacy, /terms) и панель /admin.
// ============================================================

(() => {
  const KEY = "novachat-lang";
  const ATTRS = ["title", "placeholder", "aria-label"];
  const CYRILLIC = /[\u0400-\u04FF]/;

  // Элементы с пользовательским текстом: их не переводим
  const SKIP = [
    "script",
    "style",
    ".msg-text",
    ".name-text",
    ".gm-name",
    ".gpost",
    ".gcomment-text",
    ".gcomment-name",
    ".gpost-author",
    ".post-author",
    ".sender-name",
    ".reply-text",
    ".quote",
    ".pname",
    ".uview-name",
    ".ctx-title",
    ".track-title",
    ".mp-title",
    ".mention",
    "#chatName",
    "#menuName",
    "#menuContact",
    "#channelName",
    "#channelAbout",
    "#pMusicTitle",
  ].join(", ");

  // Тексты, которые строятся в коде: ключ → русский текст
  const KEY_RU = new Map([
    ["common.back", "Назад"],
    ["common.search", "Поиск"],
    ["common.more", "Ещё"],
    ["common.cancel", "Отмена"],
    ["lang.title", "Язык"],
    ["settings.title", "Настройки"],
    ["settings.search", "Поиск в настройках"],
    ["settings.version", "NovaChat web, прототип"],
    ["settings.build", "сборка"],
    ["settings.started", "запущен"],
    ["settings.toast.soon", "Этот раздел появится в следующих версиях"],
    ["settings.toast.more", "Скоро здесь появятся дополнительные действия"],
    ["settings.help", "Помощь"],
    ["settings.account", "Аккаунт"],
    ["settings.account.sub", "Номер, имя пользователя, «О себе»"],
    ["settings.chats", "Настройки чатов"],
    ["settings.chats.sub", "Тема, обои, размер текста, отправка"],
    ["settings.animations", "Плавные анимации"],
    ["settings.animations.sub", "Переходы, появление сообщений, нажатия"],
    ["settings.privacy", "Конфиденциальность"],
    ["settings.privacy.sub", "Время захода, устройства, ключи доступа"],
    ["settings.notifications", "Уведомления"],
    ["settings.notifications.sub", "Звуки, звонки, счётчик сообщений"],
    ["settings.data", "Данные и память"],
    ["settings.data.sub", "Настройки загрузки медиафайлов"],
    ["settings.folders", "Папки с чатами"],
    ["settings.folders.sub", "Сортировка чатов по папкам"],
    ["settings.devices", "Устройства"],
    ["settings.devices.sub", "Управление активными сеансами"],
    ["settings.power", "Энергосбережение"],
    ["settings.power.sub", "Экономия энергии при низком заряде"],
    ["settings.advanced", "Дополнительно"],
    ["settings.speakers", "Динамики и камера"],
    ["settings.language", "Язык"],
    ["settings.plus", "NovaChat+"],
    ["settings.stars", "Звёзды NovaChat"],
    ["settings.gift", "Отправить подарок"],
    ["settings.ask", "Задать вопрос"],
    ["settings.faq", "Вопросы о NovaChat"],
    ["settings.features", "Возможности NovaChat"],
    ["settings.policy", "Политика конфиденциальности"],
    ["settings.logout", "Выйти из аккаунта"],
    ["settings.delete", "Удалить аккаунт"],
    ["chats.title", "Настройки чатов"],
    ["chats.group.look", "Оформление"],
    ["chats.group.send", "Отправка"],
    ["chats.theme", "Тема"],
    ["chats.theme.dark", "Тёмная"],
    ["chats.theme.light", "Светлая"],
    ["chats.wall", "Обои"],
    ["chats.wall.gradient", "Градиент"],
    ["chats.wall.plain", "Однотонные"],
    ["chats.size", "Размер текста"],
    ["chats.size.s", "Мелкий"],
    ["chats.size.m", "Обычный"],
    ["chats.size.l", "Крупный"],
    ["chats.enter", "Отправлять сообщения"],
    ["chats.enter.enter", "Enter"],
    ["chats.enter.ctrl", "Ctrl+Enter"],
    [
      "chats.enter.hint",
      "Режим Enter: сообщение отправляется по Enter, Shift+Enter переносит строку. Режим Ctrl+Enter: Enter переносит строку, отправка по Ctrl+Enter.",
    ],
  ]);

  // Точные строки: русский → английский
  const RU_EN = new Map([
    // Вход и регистрация
    ["Вход", "Log in"],
    [
      "Связь без границ. Будущее общения уже здесь.",
      "Connection without borders. The future of communication is already here.",
    ],
    ["Регистрация", "Sign up"],
    ["Email или телефон", "Email or phone"],
    ["mail@example.com или +7 999...", "mail@example.com or +7 999..."],
    ["Пароль", "Password"],
    ["Войти", "Log in"],
    ["Имя", "Name"],
    ["Как вас зовут", "Your name"],
    ["Телефон", "Phone"],
    ["Номер телефона", "Phone number"],
    ["Пароль: от 8 символов", "Password (8+ characters)"],
    ["Получить код", "Get code"],
    ["Код из 6 цифр", "6-digit code"],
    ["Подтвердить", "Confirm"],
    ["Назад", "Back"],
    ["Отправить код ещё раз", "Send the code again"],
    ["Регистрируясь, вы принимаете", "By signing up, you accept"],
    ["Условия", "Terms"],
    ["и", "and"],
    ["Политику конфиденциальности", "Privacy Policy"],
    [
      "Забыли пароль или аккаунт взломан?",
      "Forgot your password or account hacked?",
    ],
    ["Введите email или телефон", "Enter email or phone"],
    ["Введите пароль", "Enter a password"],
    ["Введите корректный email или телефон", "Enter a valid email or phone"],
    ["Введите корректный email", "Enter a valid email"],
    ["Введите номер телефона", "Enter a phone number"],
    ["Введите имя: от 2 символов", "Enter a name (2+ characters)"],
    ["Введите 6 цифр", "Enter 6 digits"],
    [
      "Пароль должен быть не короче 8 символов",
      "The password must be at least 8 characters",
    ],
    [
      "Этот email или телефон уже зарегистрирован",
      "This email or phone is already registered",
    ],
    ["Аккаунт не найден. Зарегистрируйтесь", "Account not found. Sign up"],
    ["Неверный пароль", "Wrong password"],
    ["Сначала запросите код", "Request a code first"],
    ["Код устарел. Запросите новый", "The code has expired. Request a new one"],
    ["Неверный код", "Wrong code"],
    [
      "Не удалось открыть аккаунт. Попробуйте ещё раз",
      "Could not open the account. Try again",
    ],
    [
      "Нет связи с сервером. Запущен ли node server.js?",
      "No connection to the server. Is node server.js running?",
    ],
    ["Ошибка сервера", "Server error"],
    ["Сначала войдите в аккаунт", "Sign in to your account first"],
    ["Войдите в аккаунт", "Sign in to your account"],

    // Меню и список чатов
    ["Меню", "Menu"],
    ["Профиль", "Profile"],
    ["Выйти", "Log out"],
    ["Выйти из аккаунта", "Log out of account"],
    ["Поиск", "Search"],
    ["Сменить тему", "Switch theme"],
    ["Тёмная тема", "Dark theme"],
    ["Светлая тема", "Light theme"],
    ["Выберите чат, чтобы начать общение", "Select a chat to start messaging"],
    ["Звонок", "Call"],
    ["Статистика", "Statistics"],
    ["Ещё", "More"],
    ["Закреплённое сообщение", "Pinned message"],
    ["Вниз", "Down"],
    ["Эмодзи", "Emoji"],
    ["Сообщение", "Message"],
    ["Прикрепить", "Attach"],
    ["Отправить", "Send"],
    ["Голосовое сообщение", "Voice message"],
    ["Чаты", "Chats"],
    ["Каналы", "Channels"],
    ["Пользователи", "Users"],
    ["Ничего не найдено", "Nothing found"],
    ["Чатов пока нет", "No chats yet"],
    ["Нет сообщений", "No messages"],
    ["Аккаунт удалён", "Account deleted"],
    ["Аккаунт", "Account"],
    ["официальный бот", "official bot"],
    ["Без @username", "No @username"],
    ["в сети", "online"],
    ["заблокирован", "blocked"],
    ["Сегодня", "Today"],
    ["Вчера", "Yesterday"],
    ["Отменить", "Cancel"],
    ["Редактирование", "Editing"],
    ["Оставить комментарий", "Leave a comment"],
    ["Комментарии", "Comments"],
    ["Комментарий", "Comment"],
    ["Комментариев пока нет", "No comments yet"],
    ["В канале пока нет постов", "No posts in the channel yet"],
    ["Подпишитесь, чтобы читать посты", "Subscribe to read posts"],
    ["В группе пока нет сообщений", "No messages in the group yet"],
    ["Пока нет уведомлений", "No notifications yet"],
    ["Напишите первое сообщение", "Write the first message"],
    ["Написать пост", "Write a post"],
    ["Разблокировать собеседника", "Unblock this user"],
    ["Бот только отправляет уведомления", "The bot only sends notifications"],
    ["Вы не участник", "You are not a member"],
    ["Отписаться от канала", "Unsubscribe from the channel"],
    ["Подписаться на канал", "Subscribe to the channel"],

    // Действия и уведомления
    ["Открыть профиль", "Open profile"],
    ["Заблокировать", "Block"],
    ["Разблокировать", "Unblock"],
    ["Очистить историю", "Clear history"],
    ["Удалить чат", "Delete chat"],
    ["Информация о канале", "Channel info"],
    ["Отписаться", "Unsubscribe"],
    ["Участники и настройки", "Members and settings"],
    ["Покинуть группу", "Leave group"],
    ["Написать", "Message"],
    ["Ответить", "Reply"],
    ["Копировать", "Copy"],
    ["Переслать", "Forward"],
    ["Закрепить", "Pin"],
    ["Открепить", "Unpin"],
    ["Редактировать", "Edit"],
    ["Удалить у всех", "Delete for everyone"],
    ["Удалить у меня", "Delete for me"],
    ["Подписаться", "Subscribe"],
    ["Профиль создателя", "Creator's profile"],
    ["Удалить группу", "Delete group"],
    ["Удалить канал", "Delete channel"],
    ["Удалить", "Delete"],
    ["Переслать в...", "Forward to..."],
    ["Некуда переслать", "Nowhere to forward"],
    ["Переслано", "Forwarded"],
    ["Скопировано", "Copied"],
    ["Не удалось скопировать", "Could not copy"],
    ["Браузер не разрешил копирование", "The browser did not allow copying"],
    ["Пользователь заблокирован", "User blocked"],
    ["Пользователь разблокирован", "User unblocked"],
    ["Что-то пошло не так", "Something went wrong"],
    [
      "Очистить историю? Сообщения исчезнут только у вас.",
      "Clear history? Messages will disappear only for you.",
    ],
    [
      "Удалить чат из списка? Собеседник сохранит переписку.",
      "Remove the chat from the list? The other person keeps the conversation.",
    ],
    ["Удалить сообщение у всех?", "Delete the message for everyone?"],
    ["Удалить сообщение только у вас?", "Delete the message only for you?"],
    ["Покинуть группу?", "Leave the group?"],
    ["Отписаться от канала?", "Unsubscribe from the channel?"],
    [
      "Удалить канал для всех? Это нельзя отменить.",
      "Delete the channel for everyone? This cannot be undone.",
    ],
    [
      "Удалить группу для всех? Это нельзя отменить.",
      "Delete the group for everyone? This cannot be undone.",
    ],
    ["Удалено", "Deleted"],
    ["Сохранено", "Saved"],
    ["Добавлено", "Added"],
    ["Уже в списке", "Already in the list"],
    ["Пользователь с таким @username не найден", "No user with this @username"],
    ["Вы подписались", "You subscribed"],
    ["Вы отписались", "You unsubscribed"],
    ["Вы покинули группу", "You left the group"],
    ["Назначен администратором", "Appointed as administrator"],
    ["Права сняты", "Permissions removed"],
    ["Баннер обновлён", "Banner updated"],
    ["Фото обновлено", "Photo updated"],
    [
      "Скоро: этот раздел появится в следующих версиях",
      "Soon: this section will appear in future versions",
    ],
    [
      "Закрытые каналы появятся вместе со ссылками-приглашениями",
      "Private channels will appear together with invite links",
    ],
    [
      "Скоро здесь появятся дополнительные действия",
      "More actions will appear here soon",
    ],
    ["У вас уже есть канал", "You already have a channel"],

    // Группы и каналы
    ["Создать", "Create"],
    ["Новая группа", "New group"],
    ["Новый канал", "New channel"],
    ["Создать группу или канал", "Create a group or channel"],
    ["Название", "Name"],
    ["Название канала", "Channel name"],
    ["Название группы", "Group name"],
    [
      "Название канала: не короче 3 символов",
      "Channel name: at least 3 characters",
    ],
    [
      "Название группы: не короче 2 символов",
      "Group name: at least 2 characters",
    ],
    [
      "Администраторы: @username через запятую",
      "Administrators (@username, comma-separated)",
    ],
    [
      "Участники: @username через запятую",
      "Members (@username, comma-separated)",
    ],
    [
      "Писать посты смогут создатель и администраторы. Подписчики смогут комментировать.",
      "Only the creator and administrators can post. Subscribers can comment.",
    ],
    [
      "В группе пишут все участники. Людей можно добавить позже.",
      "Everyone in the group can write. You can add people later.",
    ],
    ["Описание не указано", "No description"],
    ["Подписчики", "Subscribers"],
    ["Участники", "Members"],
    ["Администраторы", "Administrators"],
    ["Создатель", "Creator"],
    ["создатель", "creator"],
    ["администратор", "administrator"],
    ["подписчик", "subscriber"],
    ["участник", "member"],
    ["Тип канала", "Channel type"],
    ["Публичный", "Public"],
    ["Реакции", "Reactions"],
    ["Ссылки-приглашения", "Invite links"],
    ["Удалённые пользователи", "Removed users"],
    ["Последние действия", "Recent actions"],
    ["Добавить подписчика", "Add a subscriber"],
    ["Добавить участника", "Add a member"],
    ["Добавить", "Add"],
    ["Убрать из администраторов", "Remove from administrators"],
    ["Сделать администратором", "Make administrator"],
    ["Удалить из канала", "Remove from channel"],
    ["Удалить из группы", "Remove from group"],
    ["Фото", "Photo"],
    ["Баннер", "Banner"],
    ["Выбрать фото", "Choose photo"],
    ["Удалить фото", "Delete photo"],
    ["Сменить фото", "Change photo"],
    ["Сменить баннер", "Change banner"],
    ["Изменить", "Edit"],
    ["Канал", "Channel"],
    ["Группа", "Group"],
    ["Выберите изображение", "Choose an image"],

    // Профиль и чужой профиль
    ["Изменить профиль", "Edit profile"],
    ["Имя пользователя: @username", "Username (@username)"],
    ["Имя пользователя", "Username"],
    ["О себе", "About"],
    ["Пару слов о себе", "A few words about yourself"],
    ["Дата рождения", "Birthday"],
    ["День рождения", "Birthday"],
    ["Сохранить", "Save"],
    ["Отмена", "Cancel"],
    ["Музыка", "Music"],
    ["Добавить трек: до 5 МБ", "Add a track (up to 5 MB)"],
    ["Пока нет треков", "No tracks yet"],
    ["Удалить трек", "Delete track"],
    ["Играть", "Play"],
    ["Пауза", "Pause"],
    ["Мой канал", "My channel"],
    ["Открыть канал", "Open channel"],
    ["Подписаться и открыть", "Subscribe and open"],
    ["Описание", "Description"],
    ["Создать канал", "Create channel"],
    [
      "Выберите аудио: mp3, ogg, wav или m4a",
      "Choose audio: mp3, ogg, wav or m4a",
    ],
    [
      "Файл больше 5 МБ. Выберите трек короче",
      "The file is over 5 MB. Choose a shorter track",
    ],
    [
      "Трек не найден в памяти браузера. Загрузите его заново",
      "The track was not found in browser storage. Upload it again",
    ],
    ["Не удалось сохранить трек", "Could not save the track"],
    ["Не удалось удалить трек", "Could not delete the track"],
    ["Не удалось удалить фото", "Could not delete the photo"],
    ["Не удалось открыть фото", "Could not open the photo"],
    ["Не удалось сжать фото", "Could not compress the photo"],
    ["Не удалось открыть изображение", "Could not open the image"],
    ["Не удалось прочитать файл", "Could not read the file"],
    ["Не удалось создать канал", "Could not create the channel"],
    ["Не указано", "Not specified"],
    ["Не задано", "Not set"],
    ["Без описания", "No description"],
    ["Удалить это фото", "Delete this photo"],
    ["это ваш аккаунт", "this is your account"],
    ["Предыдущее фото", "Previous photo"],
    ["Следующее фото", "Next photo"],
    ["QR-код", "QR code"],
    ["Фон", "Background"],
    ["Сменить фон", "Change background"],
    ["Скопировать @username", "Copy @username"],
    ["Закрыть", "Close"],

    // Настройки
    ["Поиск в настройках", "Search settings"],
    ["NovaChat web, прототип", "NovaChat web, prototype"],
    ["Номер, имя пользователя, «О себе»", "Number, username, About"],
    [
      "Тема, обои, размер текста, отправка",
      "Theme, wallpaper, text size, sending",
    ],
    [
      "Переходы, появление сообщений, нажатия",
      "Transitions, message appearance, presses",
    ],
    ["Время захода, устройства, ключи доступа", "Last seen, devices, passkeys"],
    ["Звуки, звонки, счётчик сообщений", "Sounds, calls, message counter"],
    ["Настройки загрузки медиафайлов", "Media download settings"],
    ["Сортировка чатов по папкам", "Sort chats into folders"],
    ["Управление активными сеансами", "Manage active sessions"],
    [
      "Экономия энергии при низком заряде",
      "Saves power when the battery is low",
    ],
    ["Энергосбережение", "Battery saver"],
    ["Данные и память", "Data and storage"],
    ["Папки с чатами", "Chat folders"],
    ["Устройства", "Devices"],
    ["Дополнительно", "Advanced"],
    ["Динамики и камера", "Speakers and camera"],
    ["Язык", "Language"],
    ["Русский", "Russian"],
    ["Звёзды NovaChat", "NovaChat Stars"],
    ["Отправить подарок", "Send a gift"],
    ["Задать вопрос", "Ask a question"],
    ["Вопросы о NovaChat", "NovaChat FAQ"],
    ["Возможности NovaChat", "NovaChat features"],
    ["Политика конфиденциальности", "Privacy policy"],
    ["Условия использования", "Terms of use"],
    ["Помощь", "Help"],
    ["Поддержка", "Support"],
    ["Связаться с поддержкой", "Contact support"],
    ["Забыл пароль", "Forgot password"],
    ["Взломали аккаунт", "Account hacked"],
    [
      "Этот раздел появится в следующих версиях",
      "This section will appear in future versions",
    ],
    ["Конфиденциальность", "Privacy"],
    ["Уведомления", "Notifications"],
    ["Плавные анимации", "Smooth animations"],
    ["Настройки чатов", "Chat settings"],
    ["Настройки", "Settings"],
    ["сборка", "build"],
    ["запущен", "started"],
    ["Язык", "Language"],

    // Конфиденциальность
    ["Кто видит вашу информацию", "Who can see your information"],
    ["Кто видит номер телефона", "Who can see your phone number"],
    ["Время захода", "Last seen"],
    ["Кто видит время захода", "Who can see your last seen"],
    ["Фотографии профиля", "Profile photos"],
    ["Кто видит фото профиля", "Who can see profile photos"],
    ["Кто видит раздел «О себе»", "Who can see the About section"],
    ["Все", "Everyone"],
    ["Никто", "Nobody"],
    [
      "Сейчас работают фото профиля и «О себе». Остальное сохраняется и заработает вместе с сервером.",
      "Right now profile photos and About work. Everything else is saved and will start working with the server.",
    ],

    // Плавные анимации
    ["Выключите, если устройство тормозит", "Turn off if the device lags"],
    ["Что анимировать", "What to animate"],
    ["Скорость", "Speed"],
    ["Переходы между экранами", "Transitions between screens"],
    ["Выезд чата и открытие панелей", "Chat slide-in and panel opening"],
    ["Появление сообщений", "Message appearance"],
    ["Новые сообщения плавно появляются", "New messages appear smoothly"],
    ["Нажатия кнопок", "Button presses"],
    [
      "Кнопка чуть уменьшается при нажатии",
      "A button shrinks slightly when pressed",
    ],
    ["Пример", "Example"],
    ["Так выглядит новое сообщение", "This is how a new message looks"],
    ["Показать ещё раз", "Show again"],

    [
      "Настройки сохраняются на этом устройстве. Если в системе включено «Уменьшить движение», анимации по умолчанию выключены.",
      "Settings are saved on this device. If «Reduce motion» is turned on in your system, animations are off by default.",
    ],
    ["Скорость анимаций", "Animation speed"],
    ["Медленно", "Slow"],
    ["Обычно", "Normal"],
    ["Быстро", "Fast"],

    // Настройки чатов
    ["Оформление", "Appearance"],
    ["Отправка", "Sending"],
    ["Тема", "Theme"],
    ["Тёмная", "Dark"],
    ["Светлая", "Light"],
    ["Обои", "Wallpaper"],
    ["Градиент", "Gradient"],
    ["Однотонные", "Solid color"],
    ["Размер текста", "Text size"],
    ["Мелкий", "Small"],
    ["Обычный", "Normal"],
    ["Крупный", "Large"],
    ["Отправлять сообщения", "Send messages with"],
    [
      "Режим Enter: сообщение отправляется по Enter, Shift+Enter переносит строку. Режим Ctrl+Enter: Enter переносит строку, отправка по Ctrl+Enter.",
      "Enter mode: Enter sends the message, Shift+Enter adds a new line. Ctrl+Enter mode: Enter adds a new line, Ctrl+Enter sends.",
    ],

    // Поддержка
    ["Забыл пароль", "Forgot password"],
    ["Ошибка в приложении", "App bug"],
    ["Другой вопрос", "Other question"],
    ["Ваше имя", "Your name"],
    ["Ваш @username, если есть", "Your @username (if any)"],
    ["Email или телефон аккаунта", "Account email or phone"],
    ["Что случилось", "What happened"],
    ["Отправить обращение", "Send request"],
    [
      "Укажите email или телефон, привязанные к аккаунту",
      "Enter the email or phone linked to your account",
    ],
    [
      "Опишите проблему подробнее: от 10 символов",
      "Describe the problem in more detail (10+ characters)",
    ],
    ["Обращение отправлено", "Request sent"],
    [
      "Ответим, как только разберёмся. Если ответа долго нет, проверьте папку «Спам» и почту, которую указали.",
      "We will reply as soon as we look into it. If there is no reply for a long time, check the Spam folder and the email you provided.",
    ],
    ["Готово", "Done"],
    ["Написать в поддержку", "Contact support"],
    [
      "Укажите email или телефон, привязанные к аккаунту. Ответим на почту, которую вы укажете.",
      "Enter the email or phone linked to your account. We will reply to the email you provide.",
    ],
    [
      "Укажите email или телефон аккаунта и опишите, что изменилось: вход, имя, @username или сообщения. Поддержка проверит вход и поможет вернуть доступ. Пароль никому не сообщайте и не присылайте в обращении.",
      "Enter the account email or phone and describe what changed: sign-in, name, @username or messages. Support will check the sign-in and help you regain access. Never share your password or include it in the request.",
    ],
    [
      "Опишите, что делали и что пошло не так. Укажите устройство и браузер, если знаете.",
      "Describe what you did and what went wrong. Include your device and browser if you know them.",
    ],
    [
      "Задайте вопрос или напишите предложение. Ответим на указанную почту.",
      "Ask a question or send a suggestion. We will reply to the email you provide.",
    ],
    [
      "Как восстановить доступ, если забыл пароль?",
      "How do I recover access if I forgot my password?",
    ],
    [
      "Сброс пока делает поддержка. Выберите «Забыл пароль» и напишите email или телефон аккаунта. Ответим на почту, которую вы укажете.",
      "For now, support resets passwords. Choose «Forgot password» and write the email or phone of your account. We will reply to the email you provide.",
    ],
    [
      "Аккаунт взломали. Что делать?",
      "My account was hacked. What should I do?",
    ],
    [
      "Напишите в поддержку с темой «Взломали аккаунт» и укажите email или телефон аккаунта. Опишите, что изменилось. Пароль никому не сообщайте и не присылайте его в обращении.",
      "Write to support with the topic «Account hacked» and enter the email or phone of your account. Describe what changed. Never share your password or include it in the request.",
    ],
    [
      "Не приходит код подтверждения?",
      "The confirmation code does not arrive?",
    ],
    [
      "Проверьте папку «Спам». Код действует 10 минут. Повторно запросить его можно через минуту. Если письма нет, напишите в поддержку.",
      "Check your Spam folder. The code is valid for 10 minutes. You can request it again after one minute. If there is no email, contact support.",
    ],
    ["Что такое @username?", "What is @username?"],
    [
      "Уникальное имя, по которому вас находят в поиске. Латиница, цифры и «_», от 5 до 32 символов, с буквы. Меняется в профиле.",
      "A unique name by which people find you in search. Latin letters, digits and «_», 5 to 32 characters, starting with a letter. You can change it in your profile.",
    ],
    ["Как создать канал или группу?", "How do I create a channel or group?"],
    [
      "Нажмите круглую кнопку с карандашом внизу списка чатов и выберите «Новый канал» или «Новая группа».",
      "Tap the round pencil button at the bottom of the chat list and choose «New channel» or «New group».",
    ],
    [
      "Как удалить сообщение у всех?",
      "How do I delete a message for everyone?",
    ],
    [
      "Нажмите на сообщение правой кнопкой мыши или долгим нажатием на телефоне и выберите «Удалить у всех». Свои сообщения можно удалить у всех. В канале и группе это могут делать администраторы.",
      "Right-click a message or long-press it on a phone and choose «Delete for everyone». You can delete your own messages for everyone. In a channel or group, administrators can do this too.",
    ],
    ["Что такое NovaChat+?", "What is NovaChat+?"],
    [
      "Подписка с дополнительными возможностями. Она в разработке, подробности появятся позже.",
      "A subscription with extra features. It is in development, details will come later.",
    ],

    // Ответы сервера
    ["Имя: не короче 2 символов", "Name: at least 2 characters"],
    [
      "Имя пользователя: латиница, цифры и _, от 5 до 32 символов, начинается с буквы",
      "Username: Latin letters, digits and _, 5 to 32 characters, starting with a letter",
    ],
    ["Этот @username зарезервирован", "This @username is reserved"],
    ["Этот @username уже занят", "This @username is already taken"],
    ["Некорректная дата рождения", "Invalid birthday"],
    [
      "Дата рождения не может быть в будущем",
      "The birthday cannot be in the future",
    ],
    ["Такой канал уже есть", "This channel already exists"],
    ["Нельзя написать самому себе", "You cannot message yourself"],
    ["Пользователь не найден", "User not found"],
    ["Бота нельзя заблокировать", "You cannot block the bot"],
    ["Нельзя заблокировать себя", "You cannot block yourself"],
    [
      "Подписка доступна только для каналов",
      "Subscription is only available for channels",
    ],
    [
      "Создатель и так подписан на свой канал",
      "The creator is already subscribed to their channel",
    ],
    ["Чат не найден", "Chat not found"],
    [
      "Писать в канал могут только создатель и администраторы",
      "Only the creator and administrators can post in the channel",
    ],
    [
      "Сообщение не отправлено: пользователь заблокирован",
      "Message not sent: the user is blocked",
    ],
    ["Сообщение пустое", "The message is empty"],
    [
      "Редактирование доступно только в личных чатах",
      "Editing is only available in private chats",
    ],
    [
      "Редактировать можно только свои сообщения",
      "You can only edit your own messages",
    ],
    [
      "Удалить у всех можно только свои сообщения",
      "You can only delete your own messages for everyone",
    ],
    ["Сообщение не найдено", "Message not found"],
    ["Такой реакции нет", "No such reaction"],
    [
      "Закреплять сообщения может администратор",
      "Only an administrator can pin messages",
    ],
    [
      "Комментарии есть только в каналах",
      "Comments are only available in channels",
    ],
    ["Комментарий пустой", "The comment is empty"],
    [
      "Очистка недоступна для канала и группы",
      "Clearing is not available for channels and groups",
    ],
    ["Этот чат нельзя покинуть", "This chat cannot be left"],
    [
      "Создатель не может выйти. Удалите чат",
      "The creator cannot leave. Delete the chat",
    ],
    [
      "Участников можно менять только в каналах и группах",
      "Members can only be changed in channels and groups",
    ],
    [
      "Менять участников может создатель или администратор",
      "Only the creator or an administrator can change members",
    ],
    [
      "Удалить администратора может только создатель",
      "Only the creator can remove an administrator",
    ],
    ["Нельзя удалить создателя", "You cannot remove the creator"],
    [
      "Роли есть только в каналах и группах",
      "Roles exist only in channels and groups",
    ],
    [
      "Назначать администраторов может только создатель",
      "Only the creator can appoint administrators",
    ],
    ["Участник не найден", "Member not found"],
    ["Создатель и так главный", "The creator is already the main admin"],
    [
      "Переименовать можно канал или группу",
      "You can rename a channel or group",
    ],
    [
      "Менять название может только создатель",
      "Only the creator can change the name",
    ],
    ["Удалить можно канал или группу", "You can delete a channel or group"],
    ["Удалить может только создатель", "Only the creator can delete"],
    [
      "Фото есть только у канала и группы",
      "Photos are only available for channels and groups",
    ],
    [
      "Менять фото может только создатель",
      "Only the creator can change the photo",
    ],
    ["Некорректный файл", "Invalid file"],
    ["Нет такого действия", "No such action"],
    ["Нет такого запроса", "No such request"],
    ["Слишком большой запрос", "The request is too large"],
    ["Некорректные данные", "Invalid data"],
    ["Метод не разрешён", "Method not allowed"],
    ["Доступ запрещён", "Access denied"],
    ["Файл не найден", "File not found"],
    ["Документ не найден", "Document not found"],
    ["Некорректный адрес", "Invalid address"],
    ["Опишите проблему", "Describe the problem"],
    [
      "Не удалось отправить письмо. Попробуйте позже",
      "Could not send the email. Try again later",
    ],
    ["Название: не короче 2 символов", "Name: at least 2 characters"],
    ["Удалить аккаунт", "Delete account"],
    [
      "Возможности для тех, кто хочет больше от NovaChat",
      "Extra features for those who want more from NovaChat",
    ],
    ["Свой статус", "Custom status"],
    [
      "Короткая фраза возле ника в профиле и в переписке.",
      "A short line next to your name in your profile and in chats.",
    ],
    ["Баннер в профиле", "Profile banner"],
    [
      "Широкая картинка над аватаром. Вы выбираете её сами.",
      "A wide picture above your avatar. You pick it yourself.",
    ],
    ["Три реакции", "Three reactions"],
    [
      "На сообщение можно ответить сразу тремя эмодзи. Без NovaChat+ доступна одна.",
      "You can react to a message with three emoji at once. Without NovaChat+ only one is available.",
    ],
    ["Свои эмодзи", "Custom emoji"],
    [
      "Загрузите картинки в формате PNG и используйте их в реакциях.",
      "Upload PNG images and use them as reactions.",
    ],
    [
      "Подписка пока не подключена. Когда появятся тарифы, здесь будет кнопка оформления.",
      "The subscription is not available yet. A purchase button will appear here when plans are ready.",
    ],
    ["Скоро", "Soon"],
    ["Все", "All"],
    ["Личные", "Private"],
    ["Группы", "Groups"],
    ["Фильтр чатов", "Chat filter"],
    ["Непрочитанные", "Unread"],
    ["Начать общение", "Start messaging"],
    ["Быстрый и понятный мессенджер. Бесплатно и безопасно.", "Fast and clear messenger. Free and secure."],
    ["Продолжая, вы принимаете", "By continuing, you accept"],
    ["Вход в NovaChat", "Log in to NovaChat"],
    ["Введите номер телефона и пароль.", "Enter your phone number and password."],
    ["Введите email и пароль.", "Enter your email and password."],
    ["Введите email", "Enter your email"],
    ["Войти с помощью email", "Log in with email"],
    ["Войти с помощью телефона", "Log in with phone"],
    ["Нет аккаунта?", "No account yet?"],
    ["Зарегистрироваться", "Sign up"],
    ["Создайте аккаунт за пару минут.", "Create an account in a couple of minutes."],
    ["Уже есть аккаунт?", "Already have an account?"],
    ["Звонки", "Calls"],
    ["Контакты", "Contacts"],
    ["Поиск людей", "Search people"],
    ["Никого не найдено", "No one found"],
    ["Пользователей пока нет", "No users yet"],
    ["Звонки появятся позже", "Calls will appear later"],
    ["Подписка активна", "Active"],
    [
      "Подписка активна навсегда. Спасибо, что вы с NovaChat.",
      "Your subscription is active forever. Thank you for using NovaChat.",
    ],
    ["Удалённый аккаунт", "Deleted account"],
    ["Аккаунт заморожен", "Account frozen"],
    ["Этот сеанс", "This session"],
    [
      "Здесь все места, где открыт ваш аккаунт. Если видите незнакомый вход, завершите его и напишите в поддержку.",
      "These are all the places where your account is signed in. If you see a login you do not recognize, end it and contact support.",
    ],
    ["Завершить", "End"],
    ["Завершить все остальные сеансы", "End all other sessions"],
    ["Загружаем...", "Loading..."],
    ["Завершить все сеансы, кроме этого?", "End all sessions except this one?"],
    ["служба безопасности", "security service"],
    [
      "Служебный аккаунт нельзя заблокировать",
      "A service account cannot be blocked",
    ],
    [
      "Аккаунт и все ваши данные будут удалены без возможности восстановления: профиль, сообщения, реакции, комментарии, подписки, блокировки и фото в этом браузере.",
      "Your account and all your data will be deleted permanently: profile, messages, reactions, comments, subscriptions, blocks and photos in this browser.",
    ],
    [
      "Личные чаты с другими людьми удалятся и у собеседников.",
      "Private chats with other people will be deleted for them too.",
    ],
    [
      "Записи журнала безопасности хранятся по срокам из Политики конфиденциальности. Если вы создатель канала или группы, сначала удалите их.",
      "Security log entries are kept for the periods set in the Privacy Policy. If you own a channel or group, delete it first.",
    ],
    ["Пароль для подтверждения", "Password to confirm"],
    ["Удалить навсегда", "Delete permanently"],
    ["Я принимаю", "I accept"],
    [
      "Примите Условия и Политику конфиденциальности",
      "Accept the Terms and Privacy Policy",
    ],
    [
      "Сначала удалите свой канал или группу: без создателя они не могут работать",
      "Delete your channel or group first: they cannot work without an owner",
    ],
    [
      "Сначала снимите роль администратора в NovaControl",
      "Remove your administrator role in NovaControl first",
    ],
    [
      "Введите пароль, чтобы подтвердить удаление",
      ["Пожаловаться", "Report"],
      ["Пожаловаться на нарушение", "Report a violation"],
      ["Жалоба отправлена. Спасибо", "Report sent. Thank you"],
      [
        "Жалоба уходит модераторам. Тот, на кого вы жалуетесь, не узнает, кто её отправил.",
        "The report goes to moderators. The person you report will not know who sent it.",
      ],
      [
        "Подробности: для причины «Другое» обязательно",
        "Details (required for «Other»)",
      ],
      ["Выберите причину", "Choose a reason"],
      ["Спам или реклама", "Spam or ads"],
      ["Оскорбления или угрозы", "Insults or threats"],
      [
        "Мошенничество, просьба кодов или денег",
        "Fraud, requests for codes or money",
      ],
      ["Выдаёт себя за другого человека", "Pretends to be another person"],
      [
        "Призывы к насилию или самоповреждению",
        "Calls for violence or self-harm",
      ],
      ["Незаконный контент", "Illegal content"],
      ["Материалы с участием детей", "Content involving children"],
      ["Другое", "Other"],
      [
        "Опишите причину подробнее: от 10 символов",
        "Describe the reason in more detail (10+ characters)",
      ],
      [
        "Вы уже отправили жалобу на это. Она на рассмотрении",
        "You have already reported this. It is under review",
      ],
      [
        "Сегодня уже отправлено 20 жалоб. Попробуйте завтра",
        "You have already sent 20 reports today. Try again tomorrow",
      ],
      ["Нельзя пожаловаться на себя", "You cannot report yourself"],
      [
        "На сообщения бота нельзя пожаловаться",
        "Bot messages cannot be reported",
      ],
      [
        "Нельзя пожаловаться на своё сообщение",
        "You cannot report your own message",
      ],
      [
        "Пожаловаться можно на канал или группу",
        "You can report a channel or group",
      ],
      [
        "На это сообщение нельзя пожаловаться",
        "This message cannot be reported",
      ],
      ["Выберите причину жалобы", "Choose a reason for the report"],
      ["Выберите, на что жалуетесь", "Choose what you are reporting"],
      [
        "Укажите email или телефон, чтобы мы могли ответить",
        "Enter an email or phone so we can reply",
      ],
      [
        "Опишите ситуацию подробнее: от 20 символов",
        "Describe the situation in more detail (20+ characters)",
      ],
      [
        "Укажите @username, название канала или описание",
        "Enter an @username, channel name or description",
      ],
      "Enter your password to confirm deletion",
    ],
  ]);

  // Правила для строк с числами, датами и временем ожидания
  const MONTH_STEMS = [
    ["янв", "Jan"],
    ["фев", "Feb"],
    ["мар", "Mar"],
    ["апр", "Apr"],
    ["мая", "May"],
    ["июн", "Jun"],
    ["июл", "Jul"],
    ["авг", "Aug"],
    ["сен", "Sep"],
    ["окт", "Oct"],
    ["ноя", "Nov"],
    ["дек", "Dec"],
  ];

  function monthEn(token) {
    const found = MONTH_STEMS.find((m) => token.indexOf(m[0]) === 0);
    return found ? found[1] : null;
  }

  function nounEn(digits, word) {
    const n = Number(String(digits).replace(/[\s.,]/g, ""));
    const one = n === 1;
    if (word.indexOf("подписчик") === 0)
      return one ? "subscriber" : "subscribers";
    if (word.indexOf("участник") === 0) return one ? "member" : "members";
    return one ? "administrator" : "administrators";
  }

  function waitEn(text) {
    return text.replace("сек.", "sec.").replace("мин.", "min.");
  }

  // Правило возвращает null, если строка ему не подходит
  const RULES = [
    [
      /^(\d[\d\s.,]*) (подписчик\S*|участник\S*|администратор\S*)$/,
      (m) => m[1] + " " + nounEn(m[1], m[2]),
    ],
    [
      /^(\d{1,2}) ([а-яё]+\.?)(, \d{1,2}:\d{2})?$/,
      (m) => {
        const mo = monthEn(m[2]);
        return mo ? mo + " " + m[1] + (m[3] ? m[3] : "") : null;
      },
    ],
    [
      /^(\d{2}) ([а-яё]+\.?) (\d{4}) \((\d+) [а-яё]+\)$/,
      (m) => {
        const mo = monthEn(m[2]);
        if (!mo) return null;
        return (
          mo +
          " " +
          m[1] +
          ", " +
          m[3] +
          " (" +
          m[4] +
          " " +
          (m[4] === "1" ? "year" : "years") +
          ")"
        );
      },
    ],
    [
      /^Подписка активна до (.+)\.$/,
      (m) => "Subscription active until " + m[1] + ".",
    ],
    [/^Ответ: (.+)$/, (m) => "Reply to " + m[1]],
    [/^Переслано от (.+)$/, (m) => "Forwarded from " + m[1]],
    [/^изм\. (.+)$/, (m) => "edited " + m[1]],
    [/^Комментарии: (.+)$/, (m) => "Comments: " + m[1]],
    [/^(.+), это вы$/, (m) => m[1] + " (you)"],
    [/^Удалить (.+)\?$/, (m) => "Remove " + m[1] + "?"],
    [
      /^Название: не короче (\d+) символов$/,
      (m) => "Name: at least " + m[1] + " characters",
    ],
    [/^Не найдены: (.+)$/, (m) => "Not found: " + m[1]],
    [/^Не удалось сохранить: (.+)$/, (m) => "Could not save: " + m[1]],
    [/^Код отправлен на (.+)$/, (m) => "Code sent to " + m[1]],
    [/^Подтверждение для (.+)$/, (m) => "Confirmation for " + m[1]],
    [
      /^Демо-режим: письмо и SMS не отправляются\. Ваш код: (\d+)$/,
      (m) => "Demo mode: no email or SMS is sent. Your code: " + m[1],
    ],
    [
      /^Слишком много запросов\. Подождите (.+)$/,
      (m) => "Too many requests. Wait " + waitEn(m[1]),
    ],
    [
      /^Слишком много попыток\. Подождите (.+)$/,
      (m) => "Too many attempts. Wait " + waitEn(m[1]),
    ],
    [
      /^Слишком много неудачных попыток\. Попробуйте через (.+)$/,
      (m) => "Too many failed attempts. Try again in " + waitEn(m[1]),
    ],
    [
      /^Код уже отправлен\. Повторно запросить можно через (.+)$/,
      (m) =>
        "The code was already sent. You can request a new one in " +
        waitEn(m[1]),
    ],
    [
      /^Подождите (.+) перед следующим обращением$/,
      (m) => "Wait " + waitEn(m[1]) + " before the next request",
    ],
  ];

  const missing = new Set();

  // Переводит текст, сохраняя пробелы вокруг. Неизвестный русский текст запоминается
  function tr(text) {
    const core = text.trim();
    if (!core || !CYRILLIC.test(core)) return text;

    let out = null;
    if (RU_EN.has(core)) {
      out = RU_EN.get(core);
    } else {
      for (let i = 0; i < RULES.length; i += 1) {
        const m = core.match(RULES[i][0]);
        if (m) {
          out = RULES[i][1](m);
          if (out !== null) break;
        }
      }
    }

    if (out === null) {
      if (core.length <= 160) missing.add(core);
      return text;
    }
    const at = text.indexOf(core);
    return text.slice(0, at) + out + text.slice(at + core.length);
  }

  function lang() {
    return localStorage.getItem(KEY) === "en" ? "en" : "ru";
  }

  // Текст для кода (настройки). В русском режиме возвращает русский текст
  function t(key) {
    const ru = KEY_RU.get(key);
    if (ru === undefined) return key;
    return lang() === "en" ? tr(ru) : ru;
  }

  function set(value) {
    localStorage.setItem(KEY, value === "en" ? "en" : "ru");
    document.documentElement.lang = lang();
  }

  function inSkip(node) {
    const host =
      node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    return Boolean(host && host.closest(SKIP));
  }

  function fixText(node) {
    if (inSkip(node)) return;
    const before = node.nodeValue;
    const after = tr(before);
    if (after !== before) node.nodeValue = after;
  }

  function fixAttrs(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (inSkip(node)) return;
    ATTRS.forEach((name) => {
      const before = node.getAttribute(name);
      if (before === null) return;
      const after = tr(before);
      if (after !== before) node.setAttribute(name, after);
    });
  }

  // Переводит всё поддерево: текст и подписи
  function translateTree(root) {
    if (root.nodeType === Node.TEXT_NODE) {
      fixText(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    fixAttrs(root);
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    );
    let node = walker.nextNode();
    while (node) {
      if (node.nodeType === Node.TEXT_NODE) fixText(node);
      else fixAttrs(node);
      node = walker.nextNode();
    }
  }

  // Следит за новыми элементами, изменённым текстом и подписями
  function watch() {
    const observer = new MutationObserver((records) => {
      records.forEach((rec) => {
        if (rec.type === "childList") {
          rec.addedNodes.forEach((node) => translateTree(node));
        } else if (rec.type === "characterData") {
          fixText(rec.target);
        } else if (rec.type === "attributes") {
          fixAttrs(rec.target);
        }
      });
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
    });
  }

  // Диалоги браузера тоже переводим: их текст не попадает в DOM
  function patchDialogs() {
    const nativeConfirm = window.confirm.bind(window);
    const nativeAlert = window.alert.bind(window);
    const nativePrompt = window.prompt.bind(window);
    window.confirm = (message) => nativeConfirm(tr(String(message)));
    window.alert = (message) => nativeAlert(tr(String(message)));
    window.prompt = (message, value) =>
      nativePrompt(tr(String(message)), value);
  }

  function missingList() {
    return Array.from(missing).sort();
  }

  document.documentElement.lang = lang();
  if (lang() === "en") {
    translateTree(document.body);
    watch();
    patchDialogs();
  }

  window.NovaI18n = {
    t: t,
    lang: lang,
    set: set,
    tr: tr,
    missing: missingList,
  };
})();

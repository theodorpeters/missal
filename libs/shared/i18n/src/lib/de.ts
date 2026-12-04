/**
 * Deutsche Texte. Deutsch ist die Quelle: Jede andere Sprache muss dieselben
 * Schlüssel haben, sonst meldet TypeScript einen Fehler (siehe en.ts).
 *
 * Platzhalter stehen in doppelten geschweiften Klammern: {{name}}.
 * Sprache: einfach, freundlich, Du-Form für Schülerinnen und Schüler.
 */
export const de = {
  app: {
    name: 'Missal',
    tagline: 'Schulgeräte einfach verwalten',
  },
  common: {
    loading: 'Wird geladen …',
    save: 'Speichern',
    cancel: 'Abbrechen',
    back: 'Zurück',
    next: 'Weiter',
    copy: 'Kopieren',
    copied: 'Kopiert',
    close: 'Schließen',
    retry: 'Nochmal versuchen',
    optional: 'optional',
    language: 'Sprache',
    darkMode: 'Dunkles Design',
    comingSoon: 'Kommt in Phase 1',
  },
  nav: {
    dashboard: 'Start',
    devices: 'Geräte',
    loans: 'Ausleihen',
    appointments: 'Termine',
    tickets: 'Probleme',
    people: 'Personen',
    settings: 'Einstellungen',
    platform: 'Plattform',
    account: 'Mein Konto',
    signOut: 'Abmelden',
    switchSchool: 'Schule wechseln',
    menu: 'Menü',
    skipToContent: 'Zum Inhalt springen',
  },
  roles: {
    school_admin: 'Schul-Admin',
    device_issuer: 'Geräteausgabe',
    teacher: 'Lehrkraft',
    student: 'Schüler/in',
    guardian: 'Erziehungsberechtigte',
    platform_admin: 'Plattform-Admin',
  },
  login: {
    title: 'Anmelden',
    intro: 'Melde dich mit deinem Schulkonto an.',
    tabEmail: 'E-Mail',
    tabUsername: 'Benutzername',
    tabMagicLink: 'Link per E-Mail',
    email: 'E-Mail-Adresse',
    password: 'Passwort',
    schoolSlug: 'Schulkürzel',
    schoolSlugHint: 'Steht auf deiner Login-Karte, z. B. ziehenschule',
    username: 'Benutzername',
    submit: 'Anmelden',
    magicLinkIntro:
      'Wir schicken dir einen Link, mit dem du dich ohne Passwort anmeldest. Er gilt 10 Minuten.',
    magicLinkSubmit: 'Link schicken',
    magicLinkSent:
      'Wenn es ein Konto mit dieser Adresse gibt, ist der Link unterwegs. Schau in dein Postfach.',
    invalidCredentials: 'Die Anmeldedaten stimmen nicht. Bitte prüfe sie.',
    tooManyRequests: 'Zu viele Versuche. Bitte warte kurz.',
    forgotPassword:
      'Passwort vergessen? Wende dich an deine Schule oder nutze den Link per E-Mail.',
  },
  twoFactor: {
    verifyTitle: 'Bestätigungscode',
    verifyIntro: 'Gib den 6-stelligen Code aus deiner Authenticator-App ein.',
    code: 'Code',
    verify: 'Bestätigen',
    invalidCode: 'Der Code stimmt nicht. Versuch es mit dem nächsten Code.',
    setupTitle: 'Zwei-Faktor-Anmeldung einrichten',
    setupIntro:
      'Für deine Rolle ist ein zweiter Faktor Pflicht. Du brauchst eine Authenticator-App, z. B. Aegis, FreeOTP oder die App deines Smartphones.',
    setupPassword: 'Bestätige zuerst mit deinem Passwort.',
    setupScan:
      'Scanne den QR-Code mit deiner App und gib dann den angezeigten Code ein.',
    setupManual: 'QR-Code geht nicht? Gib diesen Schlüssel von Hand ein:',
    backupCodesTitle: 'Notfall-Codes',
    backupCodesIntro:
      'Bewahre diese Codes sicher auf. Jeder funktioniert einmal, falls du dein Handy verlierst.',
    setupDone: 'Fertig, die Zwei-Faktor-Anmeldung ist aktiv.',
    continue: 'Weiter zu Missal',
  },
  password: {
    changeTitle: 'Neues Passwort festlegen',
    changeIntro:
      'Bitte ersetze dein Startpasswort durch ein eigenes. Mindestens 10 Zeichen.',
    current: 'Aktuelles Passwort',
    new: 'Neues Passwort',
    repeat: 'Neues Passwort wiederholen',
    mismatch: 'Die Passwörter stimmen nicht überein.',
    submit: 'Passwort speichern',
    changed: 'Dein Passwort ist geändert.',
  },
  invite: {
    title: 'Einladung',
    intro: 'Du bist eingeladen, Missal an der Schule {{school}} zu nutzen.',
    rolesLabel: 'Deine Rolle',
    createAccount: 'Konto anlegen',
    givenName: 'Vorname',
    familyName: 'Nachname',
    email: 'E-Mail-Adresse',
    password: 'Passwort',
    submit: 'Einladung annehmen',
    alreadyHaveAccount:
      'Du hast schon ein Missal-Konto? Melde dich an, dann nimmst du die Einladung damit an.',
    acceptWithAccount: 'Mit meinem Konto annehmen',
    accepted: 'Geschafft! Du kannst dich jetzt anmelden.',
    invalid: 'Diese Einladung gilt nicht mehr. Bitte frag nach einer neuen.',
  },
  selectSchool: {
    title: 'Schule wählen',
    intro: 'Du bist an mehreren Schulen. Mit welcher möchtest du arbeiten?',
    none: 'Du bist noch keiner Schule zugeordnet. Bitte wende dich an deine Schule.',
  },
  dashboard: {
    greeting: 'Hallo {{name}}!',
    nextStepsTitle: 'Was ist als Nächstes zu tun?',
    cards: {
      devicesAvailable: 'Verfügbare Geräte',
      devicesInRepair: 'Geräte in Reparatur',
      devicesTotal: 'Geräte insgesamt',
      openLoans: 'Offene Ausleihen',
      openTickets: 'Offene Problemmeldungen',
      members: 'Personen an der Schule',
      pendingInvitations: 'Offene Einladungen',
      myDevices: 'Meine Geräte',
      myTickets: 'Meine Meldungen',
      childrenDevices: 'Geräte meiner Kinder',
      classDevices: 'Geräte meiner Klassen',
    },
    nextSteps: {
      inviteStaff: 'Lade Lehrkräfte und die Geräteausgabe ein.',
      createStudentAccounts:
        'Lege Konten für jüngere Schülerinnen und Schüler ohne E-Mail an.',
      phaseOne:
        'Inventar, Ausleihe, Termine und Problemmeldungen folgen in Phase 1.',
      noDevicesYet:
        'Du hast noch keine Geräte ausgeliehen. Sobald es losgeht, siehst du sie hier.',
      guardianInfo:
        'Hier siehst du bald die Leihgeräte deiner Kinder und kannst Verträge unterschreiben.',
    },
  },
  people: {
    title: 'Personen',
    invite: 'Person einladen',
    inviteIntro:
      'Die Einladung gilt 7 Tage. Ohne E-Mail-Adresse bekommst du einen Link zum Weitergeben.',
    inviteEmail: 'E-Mail-Adresse',
    inviteRoles: 'Rollen',
    inviteSubmit: 'Einladung erstellen',
    inviteCreated: 'Einladung erstellt. Link zum Weitergeben:',
    pending: 'Offene Einladungen',
    revoke: 'Zurückziehen',
    expires: 'gültig bis {{date}}',
    noEmailTitle: 'Konto ohne E-Mail anlegen',
    noEmailIntro:
      'Für jüngere Schülerinnen und Schüler. Sie melden sich mit Schulkürzel und Benutzername an und müssen das Startpasswort beim ersten Mal ändern.',
    givenName: 'Vorname',
    familyName: 'Nachname',
    username: 'Benutzername',
    usernameHint: 'Kleinbuchstaben, Ziffern, Punkt, Strich, z. B. max.m',
    guardianConsent: 'Erziehungsberechtigte müssen Verträge mitunterschreiben',
    create: 'Konto anlegen',
    loginCardTitle: 'Login-Karte',
    loginCardHint:
      'Drucke die Karte aus oder schreib die Daten ab. Das Startpasswort wird nur jetzt angezeigt.',
    print: 'Drucken',
    classColumn: 'Klasse',
    members: 'Mitglieder',
    empty: 'Noch keine Personen.',
  },
  platform: {
    title: 'Schulen auf der Plattform',
    createSchool: 'Schule anlegen',
    name: 'Name der Schule',
    slug: 'Schulkürzel',
    slugHint: 'Kleinbuchstaben, Ziffern und Bindestrich, z. B. ziehenschule',
    city: 'Ort',
    firstAdminEmail: 'E-Mail des ersten Schul-Admins',
    created:
      'Schule angelegt. Die Einladung an den Schul-Admin ist verschickt.',
    empty: 'Noch keine Schulen.',
    status: { active: 'aktiv', suspended: 'gesperrt' },
    noPersonalData:
      'Als Plattform-Admin siehst du keine personenbezogenen Daten der Schulen.',
  },
  account: {
    title: 'Mein Konto',
    twoFactorOn: 'Zwei-Faktor-Anmeldung ist aktiv.',
    twoFactorOff: 'Zwei-Faktor-Anmeldung ist aus.',
    setupTwoFactor: 'Zwei-Faktor-Anmeldung einrichten',
    changePassword: 'Passwort ändern',
  },
  empty: {
    phaseOneTitle: 'Noch nicht da',
    phaseOneText: 'Dieser Bereich kommt in Phase 1. Das Fundament steht schon.',
  },
  found: {
    title: 'Gerät gefunden?',
    text: 'Dieses Gerät gehört der {{school}}. Bitte gib es im Sekretariat ab. Danke!',
  },
  errors: {
    UNAUTHENTICATED: 'Bitte melde dich an.',
    FORBIDDEN: 'Dafür fehlt dir die Berechtigung.',
    NOT_FOUND: 'Das gibt es nicht (mehr).',
    VALIDATION_FAILED: 'Bitte prüfe deine Eingaben.',
    CONFLICT: 'Das gibt es schon oder wurde gerade geändert.',
    NO_SCHOOL_SELECTED: 'Bitte wähle zuerst eine Schule.',
    NOT_A_MEMBER: 'Du bist an dieser Schule nicht (mehr) angemeldet.',
    TWO_FACTOR_REQUIRED: 'Bitte richte zuerst die Zwei-Faktor-Anmeldung ein.',
    PASSWORD_CHANGE_REQUIRED: 'Bitte lege zuerst ein eigenes Passwort fest.',
    ACCOUNT_LOCKED:
      'Zu viele falsche Versuche. Dein Konto ist für einige Minuten gesperrt.',
    INVITATION_INVALID: 'Diese Einladung gilt nicht mehr.',
    INVITATION_EMAIL_MISMATCH:
      'Diese Einladung ist für eine andere E-Mail-Adresse.',
    USERNAME_TAKEN: 'Diesen Benutzernamen gibt es an der Schule schon.',
    EMAIL_TAKEN:
      'Für diese E-Mail-Adresse gibt es schon ein Konto. Bitte melde dich damit an.',
    SLUG_TAKEN: 'Dieses Schulkürzel ist schon vergeben.',
    INTERNAL: 'Da ist etwas schiefgelaufen. Bitte versuch es gleich nochmal.',
    NETWORK: 'Keine Verbindung zum Server.',
  },
  validation: {
    required: 'Bitte ausfüllen.',
    tooLong: 'Das ist zu lang.',
    email: 'Bitte gib eine gültige E-Mail-Adresse ein.',
    passwordTooShort: 'Mindestens 10 Zeichen.',
    schoolSlug:
      'Nur Kleinbuchstaben, Ziffern und Bindestrich, 3 bis 40 Zeichen.',
    username:
      'Nur Kleinbuchstaben, Ziffern, Punkt, Strich und Unterstrich, 3 bis 32 Zeichen.',
    rolesRequired: 'Bitte mindestens eine Rolle wählen.',
    invalid: 'Bitte prüfe diese Angabe.',
    code: 'Bitte gib die 6 Ziffern ein.',
  },
  mail: {
    footer: 'Diese E-Mail wurde automatisch von Missal verschickt.',
    magicLink: {
      subject: 'Dein Anmeldelink für Missal',
      body: 'Hallo,\n\nmit diesem Link meldest du dich bei Missal an. Er gilt 10 Minuten und nur einmal:\n\n{{url}}\n\nDu hast keinen Link angefordert? Dann kannst du diese E-Mail ignorieren.',
    },
    invitation: {
      subject: 'Einladung zu Missal',
      body: 'Hallo,\n\ndie Schule {{school}} lädt dich ein, Missal zu nutzen. Mit diesem Link legst du dein Konto an (gültig bis {{expires}}):\n\n{{url}}',
    },
  },
} as const;

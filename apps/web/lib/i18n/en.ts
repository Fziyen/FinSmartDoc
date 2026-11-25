/**
 * English interface text, the source of truth. fi.ts and sv.ts are typed as Messages,
 * so a missing or extra key fails the type check. Functions take the values to insert
 * and handle plurals.
 */
export const en = {
  common: {
    cancel: 'Cancel',
    close: 'Close',
    dismiss: 'Dismiss',
    language: 'Language',
    working: 'Working…',
  },

  time: {
    justNow: 'just now',
    minutesAgo: (n: number) => `${String(n)} min ago`,
    hoursAgo: (n: number) => `${String(n)} h ago`,
    daysAgo: (n: number) => `${String(n)} d ago`,
  },

  auth: {
    email: 'Email',
    password: 'Password',
    show: 'Show',
    hide: 'Hide',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    signInTitle: 'Sign in',
    signInSubtitle: 'Use the email and password for your account.',
    signIn: 'Sign in',
    signingIn: 'Signing in…',
    newHere: 'New here?',
    createAccountLink: 'Create an account',
    guestTitle: 'Try it without an account',
    guestBody:
      'A guest account comes with the sample documents. It is deleted, with anything you upload, after 24 hours.',
    continueAsGuest: 'Continue as guest',
    tooManyAttempts: 'Too many attempts. Wait a minute and try again.',
    twoFactorTitle: 'Two-factor sign-in',
    twoFactorSubtitle: 'Enter the 6-digit code from your authenticator app.',
    recoverySubtitle:
      'Enter one of the recovery codes you saved when you turned on 2FA. Each works once.',
    backToSignIn: 'Back to sign in',
    recoveryCode: 'Recovery code',
    authCode: 'Authentication code',
    verify: 'Verify',
    checking: 'Checking…',
    useAuthenticator: 'Use the authenticator app instead',
    useRecovery: 'Lost your phone? Use a recovery code',
    signUpTitle: 'Create your account',
    signUpSubtitle: 'Your documents stay private to your account.',
    name: 'Name',
    passwordHint: (length: number, min: number) =>
      `At least ${String(min)} characters (${String(length)}/${String(min)}). A few unrelated words work well.`,
    confirmPassword: 'Confirm password',
    createAccount: 'Create account',
    creatingAccount: 'Creating account…',
    haveAccount: 'Already have an account?',
    passwordsDiffer: 'The passwords do not match.',
    tooManySignups: 'Too many sign-ups from this network. Try again later.',
    checkForm: 'Check the form: a valid email and a name of up to 80 characters are required.',
  },

  nav: {
    overview: 'Overview',
    documents: 'Documents',
    security: 'Account security',
    askQuestion: 'Ask a question',
    hideQuestions: 'Hide questions',
    main: 'Main navigation',
    openMenu: 'Open menu',
    closeMenu: 'Close menu',
    back: 'Back',
    signOut: 'Sign out',
    signOutEverywhere: 'Sign out everywhere',
    signOutEverywhereTitle: 'End your sessions on every device',
    guestAccount: 'Guest account',
    guestDeletedIn: (hours: number) =>
      hours <= 1 ? 'Guest, deleted in under an hour' : `Guest, deleted in ${String(hours)} hours`,
    filterByName: 'Filter by name',
    filterDocuments: 'Filter documents by name',
    preview: 'Preview',
    showQuestionsPanel: 'Show questions panel',
    hideQuestionsPanel: 'Hide questions panel',
    closeQuestionsPanel: 'Close questions panel',
    pageDocument: 'Document',
  },

  dashboard: {
    intro:
      'Ask questions about your documents in Finnish, English or Swedish. Each answer links to the page or section it came from.',
    guestBanner:
      'You are using a guest account. The sample documents are included, and you can upload a few of your own. All of it is deleted when the guest account expires.',
    recentDocuments: 'Recent documents',
    allDocuments: 'All documents',
    uploaded: (n: number) =>
      n === 1
        ? '1 document uploaded and queued for processing'
        : `${String(n)} documents uploaded and queued for processing`,
    alreadyInLibrary: (name: string) => `${name} is already in your library`,
    deleted: (title: string) => `Deleted ${title}`,
    deleteFailed: (title: string, reason: string) => `Could not delete ${title}: ${reason}`,
    deleteTitle: (title: string) => `Delete ${title}?`,
    deleteBody:
      'The file, its extracted text and its search index are removed permanently. This cannot be undone.',
    deleteConfirm: 'Delete document',
    deleting: 'Deleting…',
  },

  stats: {
    documents: 'Documents',
    documentsNote: (pdf: number, word: number, sheets: number) =>
      `${String(pdf)} PDF, ${String(word)} Word${sheets ? `, ${String(sheets)} Excel/CSV` : ''}`,
    searchable: 'Searchable',
    stillProcessing: (n: number) => `${String(n)} still processing`,
    allProcessed: 'All processed',
    passages: 'Passages indexed',
    passagesNote: 'Vector and keyword search',
    failed: 'Failed',
    failedNote: 'Open a document to see why',
  },

  status: {
    queued: 'Queued',
    processing: 'Processing',
    ready: 'Indexed',
    failed: 'Failed',
  },

  table: {
    quickLook: (title: string) => `Quick Look: ${title}`,
    sideBySide: (n: number) => `View side by side (${String(n)})`,
    limitedTo: (n: number) =>
      n === 1
        ? 'Questions are limited to the 1 ticked document'
        : `Questions are limited to the ${String(n)} ticked documents`,
    tickToLimit: 'Tick documents to ask about only those',
    viewAll: (n: number) => `View all ${String(n)}`,
    upload: 'Upload',
    uploading: 'Uploading…',
    filterByStatus: 'Filter by status',
    filterAll: 'All',
    dropFiles: 'Drop PDF, Word, Excel or CSV files to upload',
    loading: 'Loading documents…',
    empty: 'No documents yet',
    emptyHint:
      'Upload a PDF, Word (.docx), Excel (.xlsx) or CSV file up to 25 MB, or drop files here.',
    limitQuestions: 'Limit questions',
    limitQuestionsTo: (title: string) => `Limit questions to ${title}`,
    name: 'Name',
    status: 'Status',
    passages: 'Passages',
    size: 'Size',
    uploadedAt: 'Uploaded',
    actions: 'Actions',
    sample: 'sample',
    pages: (n: number) => (n === 1 ? '1 page' : `${String(n)} pages`),
    deleteDoc: (title: string) => `Delete ${title}`,
    sampleCannotDelete: (title: string) => `${title} is a shared sample and cannot be deleted`,
    ownerOnly: (title: string) => `Only the owner can delete ${title}`,
    noMatch: 'No documents match the filter.',
  },

  quickLook: {
    label: 'Quick Look',
    open: 'Open',
    previous: 'Previous document',
    next: 'Next document',
    position: (i: number, n: number) => `${String(i)} of ${String(n)}`,
    hint: 'Space or Esc closes · ← → moves between documents',
  },

  compare: {
    title: 'Side by side',
    subtitle: (n: number) => `${String(n)} documents, each scrolls on its own`,
    add: 'Add a document…',
    close: (title: string) => `Close ${title}`,
    openSingle: (title: string) => `Open ${title} on its own`,
  },

  document: {
    pageShort: (n: number) => `p. ${String(n)}`,
    pageOf: (page: number, pages: number) => `Page ${String(page)} of ${String(pages)}`,
    pages: (n: number) => (n === 1 ? '1 page' : `${String(n)} pages`),
    sections: (n: number) => (n === 1 ? '1 section' : `${String(n)} sections`),
    pdf: 'PDF',
    word: 'Word document',
    sheets: (n: number) => (n === 1 ? '1 sheet' : `${String(n)} sheets`),
    xlsx: 'Excel workbook',
    csv: 'CSV file',
    rows: (start: number, end: number) =>
      start === end ? `row ${String(start)}` : `rows ${String(start)}–${String(end)}`,
    rowHeader: 'Row',
    uploadedOn: (date: string) => `uploaded ${date}`,
    viewerMode: 'Viewer mode',
    original: 'Original',
    extractedText: 'Extracted text',
    showingSource: 'Showing source:',
    openNewTab: 'Open in a new tab',
    download: 'Download',
    delete: 'Delete document',
    ownerOnly: 'Only the owner can delete',
    wordNoPreview: 'Browsers cannot display Word documents directly.',
    sheetNoPreview: 'Browsers cannot display spreadsheets directly.',
    showTable: 'Show the table',
    showText: 'Show extracted text',
    previewOff: 'Preview is off.',
    previewOn: 'Turn preview on',
    processingFailed: (error: string) => `Processing failed: ${error}`,
    textLater: 'Text is available once the document has been processed.',
    loadingText: 'Loading text…',
    page: (n: number | string) => `Page ${String(n)}`,
    introduction: 'Introduction',
    details: 'Details',
    fileName: 'File name',
    size: 'Size',
    pagesLabel: 'Pages',
    sectionsLabel: 'Sections',
    sheetsLabel: 'Sheets',
    language: 'Language',
    status: 'Status',
    indexedPassages: 'Indexed passages',
    embeddingModel: 'Embedding model',
    embeddingTokens: 'Embedding tokens',
    processingTime: 'Processing time',
    processingBreakdown: (total: string, parse: string, chunk: string, embed: string) =>
      `${total} (parse ${parse}, chunk ${chunk}, embed ${embed})`,
    documentId: 'Document ID',
  },

  chat: {
    title: 'Questions',
    clear: 'Clear conversation',
    searchingTicked: (n: number) =>
      n === 1 ? 'Searching the 1 ticked document' : `Searching the ${String(n)} ticked documents`,
    searchingAll: 'Searching all indexed documents',
    intro:
      "Ask in Finnish, English or Swedish. Answers cite the page or section they come from, and say so plainly when the documents don't cover the question.",
    forExample: 'For example:',
    examples: [
      'What is the notice period in the Northwind agreement?',
      'Mikä on tammikuun 2026 laskun eräpäivä?',
    ],
    you: 'You',
    answer: 'Answer',
    notFound: 'Not found in your documents',
    showSource: (n: number, title: string, location: string) =>
      `Show source ${String(n)}: ${title}, ${location}`,
    quoteNotVerified: '(quote not verified)',
    cloud: 'Cloud',
    local: 'Local',
    stop: 'Stop',
    modelLegend: 'Model',
    answerWith: 'Answer with',
    localModel: 'Local model',
    cloudModel: 'Cloud model',
    localStatus: (provider: string, model: string) => `${provider}, ${model}. No daily limit.`,
    chooseModelFor: (provider: string) => `${provider}: choose a model`,
    settings: 'Local model settings',
    closeSettings: 'Close settings',
    questionLabel: 'Question',
    placeholder: 'Type a question',
    ask: 'Ask',
    keyHint: 'Enter to send, Shift+Enter for a new line',
    chooseModelFirst: 'Choose a local model first, in Local model settings below.',
    progressSearching: 'Searching your documents…',
    progressGenerating: (provider: string, model: string) =>
      `Generating with ${provider}, ${model}…`,
    progressTokens: (provider: string, model: string, tokens: number) =>
      `Generating with ${provider}, ${model}… ${String(tokens)} tokens`,
    progressChecking: 'Checking citations…',
    stopped: 'Stopped.',
    refused: 'The model declined to answer this question.',
    cloudNotConfigured: 'Not configured',
    cloudBudgetUsed: 'Demo budget used up today',
    cloudNetworkLimit: 'Network limit reached today',
    cloudNoneLeft: 'No answers left today',
    cloudLeft: (remaining: number, limit: number) =>
      `${String(remaining)} of ${String(limit)} left today`,
  },

  localAi: {
    provider: 'Provider',
    serverUrl: 'Server URL',
    reset: 'Reset',
    model: 'Model',
    modelName: 'Model name',
    refresh: 'Refresh model list',
    connecting: (provider: string) => `Connecting to ${provider}…`,
    connected: (n: number) =>
      n === 1 ? 'Connected, 1 model available' : `Connected, ${String(n)} models available`,
    loadOne: ' (load or pull one first)',
    unreachable: (origin: string) => `Couldn't reach ${origin}.`,
    privacy:
      'The model runs on your computer. Your browser sends the question and the matching excerpts straight to this server, so there is no daily limit.',
    urlInvalid: 'Enter a full URL, for example http://localhost:1234/v1',
    urlProtocol: 'Use an http:// or https:// URL',
    urlNotLocal: 'Only servers on this computer (localhost) are allowed',
    hints: {
      lmstudio:
        'In LM Studio, open the Developer tab, load a model, start the server and turn on "Enable CORS".',
      ollama: (origin: string) =>
        `Run "ollama serve" and pull a model (for example "ollama pull qwen3:4b"). If requests are blocked, restart it with OLLAMA_ORIGINS="${origin}" ollama serve.`,
      'openai-compatible':
        'Any local server with an OpenAI-style /v1/chat/completions endpoint (llama.cpp, vLLM, LocalAI, Jan…). It must send CORS headers for this site.',
    },
  },

  security: {
    guestIntro: 'You are using a temporary guest account.',
    signedInAs: (email: string) => `Signed in as ${email}.`,
    twoFactor: 'Two-factor sign-in (2FA)',
    twoFactorSubtitle: 'A code from an authenticator app, in addition to your password.',
    on: 'On',
    off: 'Off',
    guestNo2fa:
      'Create an account to turn on two-factor sign-in. Guest accounts are deleted after 24 hours.',
    notConfigured:
      '2FA is not configured on this server. An administrator needs to set AUTH_ENCRYPTION_KEY.',
    confirmPassword: 'Confirm your password',
    continue: 'Continue',
    qrAlt: 'QR code for your authenticator app',
    step1: 'Scan the QR code with an authenticator app.',
    step2: 'Enter the 6-digit code it shows.',
    cantScan: "Can't scan? Enter this key manually:",
    code: 'Code',
    turnOn: 'Turn on',
    disableWarning: 'Turning 2FA off makes your account protected by the password alone.',
    regenerateWarning: 'New codes replace all existing ones.',
    codeOrRecovery: 'Authenticator code or recovery code',
    turnOff2fa: 'Turn off 2FA',
    createCodes: 'Create new codes',
    codesLeft: (n: number) => `${String(n)} of 10 recovery codes left.`,
    newCodes: 'New recovery codes',
    turnOff: 'Turn off',
    protect: 'Protect your account even if your password leaks.',
    turnOn2fa: 'Turn on 2FA',
    sessions: 'Sessions',
    sessionsSubtitle: 'Sessions end after 12 idle hours, and always 7 days after sign-in.',
    enabledToast: 'Two-factor sign-in is on',
    disabledToast: 'Two-factor sign-in is off',
    regeneratedToast: 'New recovery codes created; the old ones no longer work',
    saveCodes:
      'Save these recovery codes somewhere safe. They are shown only once, and each one lets you sign in if you lose your phone.',
    copy: 'Copy',
    copied: 'Copied',
    saved: 'I saved them',
    codesFileHeader: (email: string) =>
      `FinSmartDoc recovery codes for ${email}\nEach code works once.`,
  },

  landing: {
    metaTitle: 'FinSmartDoc: answers from your documents, with sources',
    metaDescription:
      'Ask questions about contracts, invoices and reports in Finnish, Swedish or English. Every answer cites the page or section it came from.',
    navHow: 'How it works',
    navDetails: 'Details',
    navPrivacy: 'Privacy',
    signIn: 'Sign in',
    createAccount: 'Create an account',
    openApp: 'Open your documents',
    heroTitle: 'Answers from your business documents, with the page they came from.',
    heroBody:
      'Upload contracts, invoices and reports in Finnish, Swedish or English, then ask in plain language. Each answer cites the exact page or section, and says so when your documents don’t contain the answer.',
    tryDemo: 'Try it with sample documents',
    startingDemo: 'Opening the demo…',
    demoNote: 'No sign-up needed. Guest accounts and their uploads are deleted after 24 hours.',
    previewLabel: 'Example question and answer',
    previewQuestion: 'How much notice is needed to stop the Northwind agreement from renewing?',
    previewAnswerA: 'Written notice of non-renewal at least 90 days before the current term ends',
    previewAnswerB: '. Without it, the agreement renews for another 12 months',
    previewSourceTitle: 'Northwind master services agreement',
    previewSourceLocation: 'p. 1',
    previewExcerptBefore:
      '2. Term and renewal. The agreement starts on 1 January 2026 and has an initial term of 36 months. It renews automatically for successive 12-month periods ',
    previewExcerptMark:
      'unless either party gives written notice of non-renewal at least 90 days before the end of the current term',
    previewExcerptAfter: '.',
    howTitle: 'How it works',
    steps: [
      {
        title: 'Upload',
        body: 'Add PDF, Word, Excel and CSV files. Text is extracted page by page (section by section, or row by row for spreadsheets), split into passages and indexed for both meaning and keywords.',
      },
      {
        title: 'Ask',
        body: 'Ask in Finnish, Swedish or English. Search finds the most relevant passages across your library, or only in the documents you choose.',
      },
      {
        title: 'Check',
        body: 'Every claim links to its source. Click it to open the page with the passage highlighted. If the documents don’t say, neither does the answer.',
      },
    ],
    detailsTitle: 'What you get',
    details: [
      {
        term: 'Citations you can verify',
        body: 'Sources are checked against the passages actually retrieved, so an answer can’t point to a page it never saw.',
      },
      {
        term: 'An honest “not found”',
        body: 'When the documents don’t cover a question, you are told so instead of getting a confident guess.',
      },
      {
        term: 'Finnish, Swedish and English',
        body: 'Documents, questions and this interface work in all three. Each language gets its own keyword search rules.',
      },
      {
        term: 'Your choice of model',
        body: 'Run answers on a model on your own computer (LM Studio, Ollama and others) with no limits, or use the cloud model within daily limits.',
      },
      {
        term: 'Private by default',
        body: 'Documents are visible only to your account. Access is checked inside the database search itself, not filtered afterwards.',
      },
      {
        term: 'Secure accounts',
        body: 'Strong password hashing, sessions you can end on every device, and optional two-factor sign-in.',
      },
    ],
    privacyTitle: 'Private by design',
    privacyIntro:
      'FinSmartDoc is a personal project, not a business. Nobody behind it reads, uses, shares or sells your documents, questions or answers, and nothing here exists to collect data about you.',
    privacyNeverTitle: 'Not collected',
    privacyNever: [
      'No ads, analytics or tracking scripts. The site loads nothing from third parties.',
      'No tracking cookies: only the ones that keep you signed in and remember your language.',
      'No profiles, no selling or sharing of data, and no training models on your documents.',
    ],
    privacyStoredTitle: 'Stored only to run the service',
    privacyStored: [
      'Your email, name and a hashed password, so you can sign in.',
      'Your documents and their text, visible only to your account. Deleting a document removes its file, text and search index.',
      'Your questions and answers, so answers can show their sources and quality can be measured.',
      'IP address and browser with sign-ins and cloud-model use, for security and fair-use limits. Deleted after 30 days.',
      'Guest accounts are deleted after 24 hours, with their uploads, questions and answers.',
    ],
    privacyThirdParty:
      'What leaves the server: to make text searchable, document passages and questions are sent to Voyage AI. If you choose the cloud model, your question and the matching passages are sent to Anthropic. With a local model, answers are written on your own computer.',
    closingTitle: 'See it with your own questions',
    closingBody:
      'The demo comes with invented sample contracts, invoices and reports in Finnish and English. Upload a few of your own if you like.',
    footer: 'FinSmartDoc is a portfolio project. The sample documents are invented.',
  },

  /** Messages for API error codes; anything else shows the server's own message. */
  errors: {
    network_error: 'Cannot reach the server. Check your connection and try again.',
    upload_failed: 'The file could not be uploaded. Check your connection and try again.',
    unauthorized: 'Your session has ended. Sign in again.',
    invalid_credentials: 'Wrong email or password.',
    invalid_password: 'Wrong password.',
    invalid_code: 'That code is not valid. Check it and try again.',
    login_locked: 'Too many failed attempts. The account is locked for a few minutes.',
    mfa_challenge_expired: 'The sign-in took too long. Enter your password again.',
    mfa_unavailable: 'Two-factor sign-in is not available on this server.',
    email_taken: 'An account with this email already exists.',
    weak_password:
      'Choose a stronger password: at least 12 characters, not a common one and not based on your email.',
    signup_disabled: 'New accounts are not being accepted right now.',
    guests_disabled: 'Guest accounts are turned off.',
    members_only: 'This needs a full account. Guest accounts cannot use it.',
    rate_limited: 'Too many requests. Wait a moment and try again.',
    quota_exceeded: 'The daily limit has been reached. Try again tomorrow or use a local model.',
    payload_too_large: 'The file is larger than the upload limit.',
    unsupported_media_type: 'Only PDF, Word (.docx), Excel (.xlsx) and CSV files are supported.',
    not_found: 'Not found. It may have been deleted.',
    forbidden: 'You do not have access to this.',
    upstream_unavailable: 'The answer model is not available right now. Try again shortly.',
    upstream_error: 'The answer model returned an error. Try again.',
  },
};

export type Messages = typeof en;

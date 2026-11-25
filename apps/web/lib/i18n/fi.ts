import type { Messages } from './en';

/** Suomenkielinen käyttöliittymä. Avaimet ja muoto: en.ts. */
export const fi: Messages = {
  common: {
    cancel: 'Peruuta',
    close: 'Sulje',
    dismiss: 'Sulje ilmoitus',
    language: 'Kieli',
    working: 'Käsitellään…',
  },

  time: {
    justNow: 'juuri nyt',
    minutesAgo: (n) => `${String(n)} min sitten`,
    hoursAgo: (n) => `${String(n)} t sitten`,
    daysAgo: (n) => `${String(n)} pv sitten`,
  },

  auth: {
    email: 'Sähköposti',
    password: 'Salasana',
    show: 'Näytä',
    hide: 'Piilota',
    showPassword: 'Näytä salasana',
    hidePassword: 'Piilota salasana',
    signInTitle: 'Kirjaudu sisään',
    signInSubtitle: 'Käytä tilisi sähköpostiosoitetta ja salasanaa.',
    signIn: 'Kirjaudu',
    signingIn: 'Kirjaudutaan…',
    newHere: 'Uusi käyttäjä?',
    createAccountLink: 'Luo tili',
    guestTitle: 'Kokeile ilman tiliä',
    guestBody:
      'Vierastilillä pääset käyttämään esimerkkiasiakirjoja. Tili ja kaikki lisäämäsi tiedostot poistetaan 24 tunnin kuluttua.',
    continueAsGuest: 'Jatka vieraana',
    tooManyAttempts: 'Liian monta yritystä. Odota minuutti ja yritä uudelleen.',
    twoFactorTitle: 'Kaksivaiheinen kirjautuminen',
    twoFactorSubtitle: 'Anna todennussovelluksen näyttämä 6-numeroinen koodi.',
    recoverySubtitle:
      'Anna jokin varakoodeista, jotka tallensit ottaessasi kaksivaiheisen kirjautumisen käyttöön. Kukin koodi toimii kerran.',
    backToSignIn: 'Takaisin kirjautumiseen',
    recoveryCode: 'Varakoodi',
    authCode: 'Todennuskoodi',
    verify: 'Vahvista',
    checking: 'Tarkistetaan…',
    useAuthenticator: 'Käytä sen sijaan todennussovellusta',
    useRecovery: 'Puhelin hukassa? Käytä varakoodia',
    signUpTitle: 'Luo tili',
    signUpSubtitle: 'Asiakirjasi näkyvät vain sinulle.',
    name: 'Nimi',
    passwordHint: (length, min) =>
      `Vähintään ${String(min)} merkkiä (${String(length)}/${String(min)}). Muutama toisiinsa liittymätön sana toimii hyvin.`,
    confirmPassword: 'Vahvista salasana',
    createAccount: 'Luo tili',
    creatingAccount: 'Luodaan tiliä…',
    haveAccount: 'Onko sinulla jo tili?',
    passwordsDiffer: 'Salasanat eivät täsmää.',
    tooManySignups: 'Tästä verkosta on luotu liian monta tiliä. Yritä myöhemmin uudelleen.',
    checkForm:
      'Tarkista lomake: tarvitaan kelvollinen sähköpostiosoite ja enintään 80 merkin nimi.',
  },

  nav: {
    overview: 'Yleiskatsaus',
    documents: 'Asiakirjat',
    security: 'Tilin suojaus',
    askQuestion: 'Esitä kysymys',
    hideQuestions: 'Piilota kysymykset',
    main: 'Päävalikko',
    openMenu: 'Avaa valikko',
    closeMenu: 'Sulje valikko',
    back: 'Takaisin',
    signOut: 'Kirjaudu ulos',
    signOutEverywhere: 'Kirjaudu ulos kaikkialta',
    signOutEverywhereTitle: 'Päätä istuntosi kaikilla laitteilla',
    guestAccount: 'Vierastili',
    guestDeletedIn: (hours) =>
      hours <= 1
        ? 'Vieras, poistetaan alle tunnin kuluttua'
        : `Vieras, poistetaan ${String(hours)} tunnin kuluttua`,
    filterByName: 'Suodata nimellä',
    filterDocuments: 'Suodata asiakirjoja nimellä',
    preview: 'Esikatselu',
    showQuestionsPanel: 'Näytä kysymyspaneeli',
    hideQuestionsPanel: 'Piilota kysymyspaneeli',
    closeQuestionsPanel: 'Sulje kysymyspaneeli',
    pageDocument: 'Asiakirja',
  },

  dashboard: {
    intro:
      'Kysy asiakirjoistasi suomeksi, englanniksi tai ruotsiksi. Jokainen vastaus linkittää sivulle tai osioon, josta se on peräisin.',
    guestBanner:
      'Käytät vierastiliä. Esimerkkiasiakirjat ovat mukana, ja voit lisätä muutaman omankin. Kaikki poistetaan, kun vierastili vanhenee.',
    recentDocuments: 'Viimeisimmät asiakirjat',
    allDocuments: 'Kaikki asiakirjat',
    uploaded: (n) =>
      n === 1
        ? '1 asiakirja lisätty ja jonossa käsittelyyn'
        : `${String(n)} asiakirjaa lisätty ja jonossa käsittelyyn`,
    alreadyInLibrary: (name) => `${name} on jo kirjastossasi`,
    deleted: (title) => `${title} poistettu`,
    deleteFailed: (title, reason) => `Asiakirjaa ${title} ei voitu poistaa: ${reason}`,
    deleteTitle: (title) => `Poistetaanko ${title}?`,
    deleteBody:
      'Tiedosto, siitä poimittu teksti ja hakuhakemisto poistetaan pysyvästi. Toimintoa ei voi perua.',
    deleteConfirm: 'Poista asiakirja',
    deleting: 'Poistetaan…',
  },

  stats: {
    documents: 'Asiakirjat',
    documentsNote: (pdf, word, sheets) =>
      `${String(pdf)} PDF, ${String(word)} Word${sheets ? `, ${String(sheets)} Excel/CSV` : ''}`,
    searchable: 'Haettavissa',
    stillProcessing: (n) => `${String(n)} käsittelyssä`,
    allProcessed: 'Kaikki käsitelty',
    passages: 'Indeksoidut tekstikohdat',
    passagesNote: 'Vektori- ja avainsanahaku',
    failed: 'Epäonnistuneet',
    failedNote: 'Avaa asiakirja nähdäksesi syyn',
  },

  status: {
    queued: 'Jonossa',
    processing: 'Käsitellään',
    ready: 'Indeksoitu',
    failed: 'Epäonnistui',
  },

  table: {
    quickLook: (title) => `Pikakatselu: ${title}`,
    sideBySide: (n) => `Näytä rinnakkain (${String(n)})`,
    limitedTo: (n) =>
      n === 1
        ? 'Kysymykset rajataan 1 valittuun asiakirjaan'
        : `Kysymykset rajataan ${String(n)} valittuun asiakirjaan`,
    tickToLimit: 'Valitse asiakirjat, joihin haluat rajata kysymykset',
    viewAll: (n) => `Näytä kaikki ${String(n)}`,
    upload: 'Lisää tiedosto',
    uploading: 'Lisätään…',
    filterByStatus: 'Suodata tilan mukaan',
    filterAll: 'Kaikki',
    dropFiles: 'Pudota PDF-, Word-, Excel- tai CSV-tiedostoja lisätäksesi ne',
    loading: 'Ladataan asiakirjoja…',
    empty: 'Ei vielä asiakirjoja',
    emptyHint:
      'Lisää enintään 25 Mt:n PDF-, Word- (.docx), Excel- (.xlsx) tai CSV-tiedosto tai pudota tiedostoja tähän.',
    limitQuestions: 'Rajaa kysymykset',
    limitQuestionsTo: (title) => `Rajaa kysymykset asiakirjaan ${title}`,
    name: 'Nimi',
    status: 'Tila',
    passages: 'Tekstikohdat',
    size: 'Koko',
    uploadedAt: 'Lisätty',
    actions: 'Toiminnot',
    sample: 'esimerkki',
    pages: (n) => (n === 1 ? '1 sivu' : `${String(n)} sivua`),
    deleteDoc: (title) => `Poista ${title}`,
    sampleCannotDelete: (title) => `${title} on jaettu esimerkki, eikä sitä voi poistaa`,
    ownerOnly: (title) => `Vain omistaja voi poistaa asiakirjan ${title}`,
    noMatch: 'Suodatinta vastaavia asiakirjoja ei löytynyt.',
  },

  quickLook: {
    label: 'Pikakatselu',
    open: 'Avaa',
    previous: 'Edellinen asiakirja',
    next: 'Seuraava asiakirja',
    position: (i, n) => `${String(i)}/${String(n)}`,
    hint: 'Välilyönti tai Esc sulkee · ← → siirtyy asiakirjasta toiseen',
  },

  compare: {
    title: 'Rinnakkain',
    subtitle: (n) => `${String(n)} asiakirjaa, kukin vierii erikseen`,
    add: 'Lisää asiakirja…',
    close: (title) => `Sulje ${title}`,
    openSingle: (title) => `Avaa ${title} yksinään`,
  },

  document: {
    pageShort: (n) => `s. ${String(n)}`,
    pageOf: (page, pages) => `Sivu ${String(page)}/${String(pages)}`,
    pages: (n) => (n === 1 ? '1 sivu' : `${String(n)} sivua`),
    sections: (n) => (n === 1 ? '1 osio' : `${String(n)} osiota`),
    pdf: 'PDF',
    word: 'Word-asiakirja',
    sheets: (n) => (n === 1 ? '1 taulukko' : `${String(n)} taulukkoa`),
    xlsx: 'Excel-työkirja',
    csv: 'CSV-tiedosto',
    rows: (start, end) =>
      start === end ? `rivi ${String(start)}` : `rivit ${String(start)}–${String(end)}`,
    rowHeader: 'Rivi',
    uploadedOn: (date) => `lisätty ${date}`,
    viewerMode: 'Näkymä',
    original: 'Alkuperäinen',
    extractedText: 'Poimittu teksti',
    showingSource: 'Lähde:',
    openNewTab: 'Avaa uudessa välilehdessä',
    download: 'Lataa',
    delete: 'Poista asiakirja',
    ownerOnly: 'Vain omistaja voi poistaa',
    wordNoPreview: 'Selaimet eivät pysty näyttämään Word-asiakirjoja suoraan.',
    sheetNoPreview: 'Selaimet eivät pysty näyttämään laskentataulukoita suoraan.',
    showTable: 'Näytä taulukko',
    showText: 'Näytä poimittu teksti',
    previewOff: 'Esikatselu on pois päältä.',
    previewOn: 'Ota esikatselu käyttöön',
    processingFailed: (error) => `Käsittely epäonnistui: ${error}`,
    textLater: 'Teksti on saatavilla, kun asiakirja on käsitelty.',
    loadingText: 'Ladataan tekstiä…',
    page: (n) => `Sivu ${String(n)}`,
    introduction: 'Johdanto',
    details: 'Tiedot',
    fileName: 'Tiedostonimi',
    size: 'Koko',
    pagesLabel: 'Sivuja',
    sectionsLabel: 'Osioita',
    sheetsLabel: 'Taulukoita',
    language: 'Kieli',
    status: 'Tila',
    indexedPassages: 'Indeksoidut tekstikohdat',
    embeddingModel: 'Upotusmalli',
    embeddingTokens: 'Upotuksen tokenit',
    processingTime: 'Käsittelyaika',
    processingBreakdown: (total, parse, chunk, embed) =>
      `${total} (jäsennys ${parse}, pilkonta ${chunk}, upotus ${embed})`,
    documentId: 'Asiakirjan tunniste',
  },

  chat: {
    title: 'Kysymykset',
    clear: 'Tyhjennä keskustelu',
    searchingTicked: (n) =>
      n === 1 ? 'Haetaan 1 valitusta asiakirjasta' : `Haetaan ${String(n)} valitusta asiakirjasta`,
    searchingAll: 'Haetaan kaikista indeksoiduista asiakirjoista',
    intro:
      'Kysy suomeksi, englanniksi tai ruotsiksi. Vastaukset viittaavat sivuun tai osioon, josta ne ovat peräisin, ja kertovat suoraan, jos asiakirjoista ei löydy vastausta.',
    forExample: 'Esimerkiksi:',
    examples: [
      'Mikä on tammikuun 2026 laskun eräpäivä?',
      'Mikä on Northwind-sopimuksen irtisanomisaika?',
    ],
    you: 'Sinä',
    answer: 'Vastaus',
    notFound: 'Ei löytynyt asiakirjoistasi',
    showSource: (n, title, location) => `Näytä lähde ${String(n)}: ${title}, ${location}`,
    quoteNotVerified: '(lainausta ei vahvistettu)',
    cloud: 'Pilvi',
    local: 'Paikallinen',
    stop: 'Pysäytä',
    modelLegend: 'Malli',
    answerWith: 'Vastausmalli',
    localModel: 'Paikallinen malli',
    cloudModel: 'Pilvimalli',
    localStatus: (provider, model) => `${provider}, ${model}. Ei päivittäistä rajaa.`,
    chooseModelFor: (provider) => `${provider}: valitse malli`,
    settings: 'Paikallisen mallin asetukset',
    closeSettings: 'Sulje asetukset',
    questionLabel: 'Kysymys',
    placeholder: 'Kirjoita kysymys',
    ask: 'Kysy',
    keyHint: 'Enter lähettää, Vaihto+Enter tekee rivinvaihdon',
    chooseModelFirst: 'Valitse ensin paikallinen malli alta kohdasta Paikallisen mallin asetukset.',
    progressSearching: 'Haetaan asiakirjoistasi…',
    progressGenerating: (provider, model) => `Luodaan vastausta: ${provider}, ${model}…`,
    progressTokens: (provider, model, tokens) =>
      `Luodaan vastausta: ${provider}, ${model}… ${String(tokens)} tokenia`,
    progressChecking: 'Tarkistetaan lähdeviitteitä…',
    stopped: 'Pysäytetty.',
    refused: 'Malli kieltäytyi vastaamasta tähän kysymykseen.',
    cloudNotConfigured: 'Ei määritetty',
    cloudBudgetUsed: 'Demon päiväbudjetti on käytetty',
    cloudNetworkLimit: 'Verkon päiväraja on täynnä',
    cloudNoneLeft: 'Ei vastauksia jäljellä tänään',
    cloudLeft: (remaining, limit) => `${String(remaining)}/${String(limit)} jäljellä tänään`,
  },

  localAi: {
    provider: 'Palvelu',
    serverUrl: 'Palvelimen osoite',
    reset: 'Palauta',
    model: 'Malli',
    modelName: 'Mallin nimi',
    refresh: 'Päivitä malliluettelo',
    connecting: (provider) => `Yhdistetään: ${provider}…`,
    connected: (n) =>
      n === 1 ? 'Yhdistetty, 1 malli saatavilla' : `Yhdistetty, ${String(n)} mallia saatavilla`,
    loadOne: ' (lataa tai hae ensin malli)',
    unreachable: (origin) => `Palvelimeen ${origin} ei saatu yhteyttä.`,
    privacy:
      'Malli toimii omalla tietokoneellasi. Selaimesi lähettää kysymyksen ja osuvat otteet suoraan tälle palvelimelle, joten päivittäistä rajaa ei ole.',
    urlInvalid: 'Anna koko osoite, esimerkiksi http://localhost:1234/v1',
    urlProtocol: 'Käytä http://- tai https://-osoitetta',
    urlNotLocal: 'Vain tämän tietokoneen palvelimet (localhost) ovat sallittuja',
    hints: {
      lmstudio:
        'Avaa LM Studiossa Developer-välilehti, lataa malli, käynnistä palvelin ja ota käyttöön "Enable CORS".',
      ollama: (origin) =>
        `Käynnistä "ollama serve" ja hae malli (esimerkiksi "ollama pull qwen3:4b"). Jos pyynnöt estetään, käynnistä se uudelleen komennolla OLLAMA_ORIGINS="${origin}" ollama serve.`,
      'openai-compatible':
        'Mikä tahansa paikallinen palvelin, jossa on OpenAI-tyylinen /v1/chat/completions-rajapinta (llama.cpp, vLLM, LocalAI, Jan…). Sen täytyy lähettää CORS-otsakkeet tälle sivustolle.',
    },
  },

  security: {
    guestIntro: 'Käytät väliaikaista vierastiliä.',
    signedInAs: (email) => `Kirjautuneena: ${email}.`,
    twoFactor: 'Kaksivaiheinen kirjautuminen',
    twoFactorSubtitle: 'Salasanan lisäksi koodi todennussovelluksesta.',
    on: 'Käytössä',
    off: 'Ei käytössä',
    guestNo2fa:
      'Luo tili ottaaksesi kaksivaiheisen kirjautumisen käyttöön. Vierastilit poistetaan 24 tunnin kuluttua.',
    notConfigured:
      'Kaksivaiheista kirjautumista ei ole määritetty tällä palvelimella. Ylläpitäjän on asetettava AUTH_ENCRYPTION_KEY.',
    confirmPassword: 'Vahvista salasanasi',
    continue: 'Jatka',
    qrAlt: 'QR-koodi todennussovellusta varten',
    step1: 'Skannaa QR-koodi todennussovelluksella.',
    step2: 'Anna sovelluksen näyttämä 6-numeroinen koodi.',
    cantScan: 'Etkö voi skannata? Syötä tämä avain käsin:',
    code: 'Koodi',
    turnOn: 'Ota käyttöön',
    disableWarning:
      'Kun kaksivaiheinen kirjautuminen poistetaan käytöstä, tiliäsi suojaa vain salasana.',
    regenerateWarning: 'Uudet koodit korvaavat kaikki nykyiset.',
    codeOrRecovery: 'Todennuskoodi tai varakoodi',
    turnOff2fa: 'Poista kaksivaiheinen kirjautuminen',
    createCodes: 'Luo uudet koodit',
    codesLeft: (n) => `${String(n)}/10 varakoodia jäljellä.`,
    newCodes: 'Uudet varakoodit',
    turnOff: 'Poista käytöstä',
    protect: 'Suojaa tilisi, vaikka salasanasi vuotaisi.',
    turnOn2fa: 'Ota kaksivaiheinen kirjautuminen käyttöön',
    sessions: 'Istunnot',
    sessionsSubtitle:
      'Istunto päättyy 12 tunnin käyttämättömyyden jälkeen ja viimeistään 7 päivää kirjautumisesta.',
    enabledToast: 'Kaksivaiheinen kirjautuminen on käytössä',
    disabledToast: 'Kaksivaiheinen kirjautuminen on poistettu käytöstä',
    regeneratedToast: 'Uudet varakoodit luotu; vanhat eivät enää toimi',
    saveCodes:
      'Tallenna nämä varakoodit turvalliseen paikkaan. Ne näytetään vain kerran, ja jokaisella voit kirjautua, jos puhelimesi katoaa.',
    copy: 'Kopioi',
    copied: 'Kopioitu',
    saved: 'Tallensin ne',
    codesFileHeader: (email) =>
      `FinSmartDocin varakoodit tilille ${email}\nKukin koodi toimii kerran.`,
  },

  landing: {
    metaTitle: 'FinSmartDoc: vastauksia asiakirjoistasi lähteineen',
    metaDescription:
      'Kysy sopimuksista, laskuista ja raporteista suomeksi, ruotsiksi tai englanniksi. Jokainen vastaus kertoo sivun tai osion, josta se on peräisin.',
    navHow: 'Näin se toimii',
    navDetails: 'Ominaisuudet',
    navPrivacy: 'Tietosuoja',
    signIn: 'Kirjaudu',
    createAccount: 'Luo tili',
    openApp: 'Avaa asiakirjasi',
    heroTitle: 'Vastauksia yrityksesi asiakirjoista ja sivu, josta ne löytyvät.',
    heroBody:
      'Lisää sopimukset, laskut ja raportit suomeksi, ruotsiksi tai englanniksi ja kysy tavallisella kielellä. Jokainen vastaus viittaa tarkkaan sivuun tai osioon ja kertoo suoraan, jos asiakirjoista ei löydy vastausta.',
    tryDemo: 'Kokeile esimerkkiasiakirjoilla',
    startingDemo: 'Avataan demoa…',
    demoNote:
      'Rekisteröitymistä ei tarvita. Vierastilit ja niihin lisätyt tiedostot poistetaan 24 tunnin kuluttua.',
    previewLabel: 'Esimerkkikysymys ja -vastaus',
    previewQuestion: 'Miten aikaisin Northwind-sopimuksen jatkuminen pitää irtisanoa?',
    previewAnswerA: 'Kirjallisesti vähintään 90 päivää ennen kuluvan sopimuskauden päättymistä',
    previewAnswerB: '. Muuten sopimus jatkuu seuraavat 12 kuukautta',
    previewSourceTitle: 'Northwind master services agreement',
    previewSourceLocation: 's. 1',
    previewExcerptBefore:
      '2. Term and renewal. The agreement starts on 1 January 2026 and has an initial term of 36 months. It renews automatically for successive 12-month periods ',
    previewExcerptMark:
      'unless either party gives written notice of non-renewal at least 90 days before the end of the current term',
    previewExcerptAfter: '.',
    howTitle: 'Näin se toimii',
    steps: [
      {
        title: 'Lisää',
        body: 'Lisää PDF-, Word-, Excel- ja CSV-tiedostoja. Teksti poimitaan sivu, osio tai taulukon rivi kerrallaan, pilkotaan tekstikohdiksi ja indeksoidaan sekä merkityksen että avainsanojen mukaan.',
      },
      {
        title: 'Kysy',
        body: 'Kysy suomeksi, ruotsiksi tai englanniksi. Haku löytää osuvimmat kohdat koko kirjastostasi tai vain valitsemistasi asiakirjoista.',
      },
      {
        title: 'Tarkista',
        body: 'Jokainen väite linkittää lähteeseensä. Napsauttamalla avautuu sivu, jolla kohta on korostettuna. Jos asiakirjat eivät kerro, ei vastauskaan arvaa.',
      },
    ],
    detailsTitle: 'Mitä saat',
    details: [
      {
        term: 'Tarkistettavat lähdeviitteet',
        body: 'Lähteet tarkistetaan haussa löytyneitä tekstikohtia vasten, joten vastaus ei voi viitata sivuun, jota se ei ole nähnyt.',
      },
      {
        term: 'Rehellinen ”ei löytynyt”',
        body: 'Kun asiakirjat eivät kata kysymystä, saat tiedon siitä varman kuuloisen arvauksen sijaan.',
      },
      {
        term: 'Suomi, ruotsi ja englanti',
        body: 'Asiakirjat, kysymykset ja tämä käyttöliittymä toimivat kaikilla kolmella. Jokaisella kielellä on omat avainsanahaun sääntönsä.',
      },
      {
        term: 'Valitse malli itse',
        body: 'Aja vastaukset omalla tietokoneellasi toimivalla mallilla (LM Studio, Ollama ja muut) ilman rajoja tai käytä pilvimallia päivittäisten rajojen puitteissa.',
      },
      {
        term: 'Yksityinen oletuksena',
        body: 'Asiakirjasi näkyvät vain sinun tilillesi. Käyttöoikeus tarkistetaan itse tietokantahaussa, ei jälkikäteen suodattamalla.',
      },
      {
        term: 'Turvalliset tilit',
        body: 'Vahva salasanojen tiivistys, istunnot, jotka voit päättää kaikilla laitteilla, ja valinnainen kaksivaiheinen kirjautuminen.',
      },
    ],
    privacyTitle: 'Yksityisyys lähtökohtana',
    privacyIntro:
      'FinSmartDoc on henkilökohtainen projekti, ei liiketoimintaa. Kukaan sen takana ei lue, käytä, jaa tai myy asiakirjojasi, kysymyksiäsi tai vastauksiasi, eikä palvelu ole olemassa tietojesi keräämistä varten.',
    privacyNeverTitle: 'Ei kerätä',
    privacyNever: [
      'Ei mainoksia, analytiikkaa eikä seurantaskriptejä. Sivusto ei lataa mitään kolmansilta osapuolilta.',
      'Ei seurantaevästeitä: vain ne, jotka pitävät sinut kirjautuneena ja muistavat kielesi.',
      'Ei profilointia, ei tietojen myyntiä tai jakamista eikä mallien kouluttamista asiakirjoillasi.',
    ],
    privacyStoredTitle: 'Tallennetaan vain palvelun toimintaa varten',
    privacyStored: [
      'Sähköpostiosoitteesi, nimesi ja tiivistetty salasana, jotta voit kirjautua.',
      'Asiakirjasi ja niiden teksti, jotka näkyvät vain sinun tilillesi. Asiakirjan poistaminen poistaa tiedoston, tekstin ja hakuhakemiston.',
      'Kysymyksesi ja vastaukset, jotta vastaukset voivat näyttää lähteensä ja laatua voidaan mitata.',
      'IP-osoite ja selain kirjautumisten ja pilvimallin käytön yhteydessä tietoturvaa ja kohtuukäytön rajoja varten. Poistetaan 30 päivän kuluttua.',
      'Vierastilit poistetaan 24 tunnin kuluttua lisättyine tiedostoineen, kysymyksineen ja vastauksineen.',
    ],
    privacyThirdParty:
      'Mitä palvelimelta lähtee: jotta teksti olisi haettavissa, asiakirjojen tekstikohdat ja kysymykset lähetetään Voyage AI:lle. Jos valitset pilvimallin, kysymyksesi ja osuvat tekstikohdat lähetetään Anthropicille. Paikallista mallia käytettäessä vastaukset kirjoitetaan omalla tietokoneellasi.',
    closingTitle: 'Kokeile omilla kysymyksilläsi',
    closingBody:
      'Demossa on keksittyjä esimerkkisopimuksia, -laskuja ja -raportteja suomeksi ja englanniksi. Voit myös lisätä muutaman omasi.',
    footer: 'FinSmartDoc on portfolioprojekti. Esimerkkiasiakirjat ovat keksittyjä.',
  },

  errors: {
    network_error: 'Palvelimeen ei saada yhteyttä. Tarkista yhteys ja yritä uudelleen.',
    unauthorized: 'Istuntosi on päättynyt. Kirjaudu uudelleen.',
    invalid_credentials: 'Väärä sähköpostiosoite tai salasana.',
    invalid_password: 'Väärä salasana.',
    invalid_code: 'Koodi ei kelpaa. Tarkista se ja yritä uudelleen.',
    login_locked: 'Liian monta epäonnistunutta yritystä. Tili on lukittu muutamaksi minuutiksi.',
    mfa_challenge_expired: 'Kirjautuminen kesti liian kauan. Anna salasanasi uudelleen.',
    mfa_unavailable: 'Kaksivaiheinen kirjautuminen ei ole käytettävissä tällä palvelimella.',
    email_taken: 'Tällä sähköpostiosoitteella on jo tili.',
    weak_password:
      'Valitse vahvempi salasana: vähintään 12 merkkiä, ei yleinen eikä sähköpostiosoitteeseesi perustuva.',
    signup_disabled: 'Uusia tilejä ei tällä hetkellä oteta vastaan.',
    guests_disabled: 'Vierastilit eivät ole käytössä.',
    members_only: 'Tämä vaatii varsinaisen tilin. Vierastileillä sitä ei voi käyttää.',
    rate_limited: 'Liian monta pyyntöä. Odota hetki ja yritä uudelleen.',
    quota_exceeded: 'Päiväraja on täynnä. Yritä huomenna uudelleen tai käytä paikallista mallia.',
    payload_too_large: 'Tiedosto ylittää sallitun enimmäiskoon.',
    upload_failed: 'Tiedoston lähetys epäonnistui. Tarkista yhteys ja yritä uudelleen.',
    unsupported_media_type:
      'Vain PDF-, Word- (.docx), Excel- (.xlsx) ja CSV-tiedostot ovat tuettuja.',
    not_found: 'Ei löytynyt. Se on ehkä poistettu.',
    forbidden: 'Sinulla ei ole tähän käyttöoikeutta.',
    upstream_unavailable: 'Vastausmalli ei ole juuri nyt käytettävissä. Yritä hetken kuluttua.',
    upstream_error: 'Vastausmalli palautti virheen. Yritä uudelleen.',
  },
};

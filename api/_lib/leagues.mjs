// MATCH MATRIX - Regole ufficiali filtro Campionati Calcio (da foglio Excel) e Tennis.
// Applica un FILTRO STABILE: decide solo inclusione/esclusione, non riordina mai.

const EXCLUDE_KEYWORDS = [
  "WOMEN", "FEMMINILE", "FEMENINA", "FRAUEN", "FEMININ", "VROUWEN", "DAMER", "KVINNER", "NAISET",
  "U17", "U18", "U19", "U20", "U21", "U23", "UNDER 17", "UNDER 18", "UNDER 19", "UNDER 20", "UNDER 21", "UNDER 23",
  "YOUTH", "PRIMAVERA", "RESERVE", "RESERVES", "SUB-17", "SUB-19", "SUB-20", "SUB-21", "SUB-23", "JUNIOR",
  "COPPA", "CUP", "SUPERCOPPA", "SUPERCUP", "SUPER CUP", "TROPHY", "SHIELD", "COUPE", "POKAL", "TAÇA", "BEKER", "KUPA",
  "FRIENDLY", "FRIENDLIES", "AMICHEVOLE", "AMICHEVOLI", "QUALIFIC", "PLAYOFF", "PLAY-OFF", "PLAYOUT",
  "BEACH", "FUTSAL", "INDOOR", "3. LIGA", "SERIE C", "SERIE D", "LEAGUE ONE", "LEAGUE TWO",
  "NATIONAL LEAGUE", "REGIONAL", "OBERLIGA", "REGIONALLIGA", "TERCERA", "PRIMERA RFEF", "SEGUNDA RFEF",
  "SERIE C1", "3. DIVISION", "3RD DIVISION"
];

// Mappa Paese (italiano/inglese) -> divisioni autorizzate (1a e 2a divisione maschile)
const ALLOWED_LEAGUES = [
  { countries: ["FRANCIA", "FRANCE"], divisions: ["ligue 1", "ligue 2"] },
  { countries: ["GERMANIA", "GERMANY"], divisions: ["bundesliga", "2. bundesliga"] },
  { countries: ["INGHILTERRA", "ENGLAND"], divisions: ["premier league", "championship"] },
  { countries: ["ITALIA", "ITALY"], divisions: ["serie a", "serie b"] },
  { countries: ["OLANDA", "PAESI BASSI", "NETHERLANDS"], divisions: ["eredivisie", "eerste divisie"] },
  { countries: ["SPAGNA", "SPAIN"], divisions: ["laliga", "laliga2", "la liga", "la liga 2"] },
  { countries: ["ALGERIA"], divisions: ["ligue 1", "ligue 2"] },
  { countries: ["ARABIA SAUDITA", "SAUDI ARABIA"], divisions: ["saudi pro league", "pro league", "saudi first division", "division 1"] },
  { countries: ["ARGENTINA"], divisions: ["liga profesional", "primera nacional", "torneo betano"] },
  { countries: ["AUSTRIA"], divisions: ["bundesliga", "2. liga"] },
  { countries: ["BELGIO", "BELGIUM"], divisions: ["jupiler pro league", "challenger pro league"] },
  { countries: ["BRASILE", "BRAZIL"], divisions: ["serie a", "série a", "serie b", "série b", "brasileirao"] },
  { countries: ["CANADA"], divisions: ["canadian premier league"] },
  { countries: ["CILE", "CHILE"], divisions: ["primera division", "primera división", "primera b", "liga de primera"] },
  { countries: ["CINA", "CHINA"], divisions: ["chinese super league", "super league", "china league one", "jia league"] },
  { countries: ["COLOMBIA"], divisions: ["primera a", "primera b"] },
  { countries: ["COSTA RICA"], divisions: ["primera division", "primera división", "liga de ascenso"] },
  { countries: ["CROAZIA", "CROATIA"], divisions: ["hnl", "supersport hnl", "prva nl"] },
  { countries: ["DANIMARCA", "DENMARK"], divisions: ["superliga", "1st division", "1. division"] },
  { countries: ["ECUADOR"], divisions: ["ligapro serie a", "ligapro serie b", "liga pro"] },
  { countries: ["EMIRATI ARABI UNITI", "UNITED ARAB EMIRATES", "UAE"], divisions: ["uae pro league", "pro league", "uae first division", "division 1"] },
  { countries: ["FINLANDIA", "FINLAND"], divisions: ["veikkausliiga", "ykkosliiga", "ykkösliiga"] },
  { countries: ["GIAPPONE", "JAPAN"], divisions: ["j1 league", "j2 league"] },
  { countries: ["GRECIA", "GREECE"], divisions: ["super league", "super league 2"] },
  { countries: ["IRAN"], divisions: ["persian gulf pro league", "azadegan league"] },
  { countries: ["IRLANDA", "IRELAND"], divisions: ["premier division", "first division"] },
  { countries: ["MESSICO", "MEXICO"], divisions: ["liga mx", "liga de expansion mx", "liga de expansión mx"] },
  { countries: ["NORVEGIA", "NORWAY"], divisions: ["eliteserien", "1. divisjon", "obos-ligaen"] },
  { countries: ["PARAGUAY"], divisions: ["primera division", "primera división", "copa de primera", "division intermedia", "división intermedia"] },
  { countries: ["PERU", "PERÙ"], divisions: ["liga 1", "liga 2"] },
  { countries: ["POLONIA", "POLAND"], divisions: ["ekstraklasa", "i liga", "1. liga"] },
  { countries: ["PORTOGALLO", "PORTUGAL"], divisions: ["primeira liga", "liga portugal", "liga portugal 2", "ligapro"] },
  { countries: ["QATAR"], divisions: ["qatar stars league", "stars league", "qatari second division", "second division"] },
  { countries: ["REPUBBLICA CECA", "CZECH REPUBLIC", "CZECHIA"], divisions: ["czech first league", "chance liga", "1. liga", "czech national football league", "chnl"] },
  { countries: ["ROMANIA"], divisions: ["superliga", "liga ii", "liga 2"] },
  { countries: ["RUSSIA"], divisions: ["premier league", "first league", "fnl"] },
  { countries: ["SCOZIA", "SCOTLAND"], divisions: ["scottish premiership", "premiership", "scottish championship", "championship"] },
  { countries: ["SERBIA"], divisions: ["superliga", "super liga", "prva liga"] },
  { countries: ["SLOVACCHIA", "SLOVAKIA"], divisions: ["nike liga", "niké liga", "2. liga"] },
  { countries: ["SLOVENIA"], divisions: ["prvaliga", "prva liga", "2. snl"] },
  { countries: ["COREA DEL SUD", "SOUTH KOREA"], divisions: ["k league 1", "k league 2"] },
  { countries: ["SVEZIA", "SWEDEN"], divisions: ["allsvenskan", "superettan"] },
  { countries: ["SVIZZERA", "SWITZERLAND"], divisions: ["super league", "challenge league"] },
  { countries: ["TUNISIA"], divisions: ["ligue professionnelle 1", "ligue professionnelle 2", "ligue 1", "ligue 2"] },
  { countries: ["TURCHIA", "TURKEY", "TÜRKIYE"], divisions: ["super lig", "süper lig", "1. lig"] },
  { countries: ["UCRAINA", "UKRAINE"], divisions: ["premier league", "persha liha"] },
  { countries: ["URUGUAY"], divisions: ["primera division", "primera división", "liga auf", "segunda division", "segunda división"] },
  { countries: ["USA", "STATI UNITI", "UNITED STATES"], divisions: ["mls", "usl championship"] },
];

function stripAccents(str) {
  return (str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function isCalcioLeagueAllowed(country, leagueName) {
  const rawCountry = (country || "").trim().toUpperCase();
  let pureLeague = (leagueName || "").trim();
  if (pureLeague.includes(":")) {
    pureLeague = pureLeague.split(":").pop().trim();
  }
  const fullUpper = `${rawCountry} ${pureLeague}`.toUpperCase();

  for (const kw of EXCLUDE_KEYWORDS) {
    if (fullUpper.includes(kw)) return false;
  }

  const countryNorm = stripAccents(rawCountry);
  const leagueNorm = stripAccents(pureLeague.toLowerCase());

  for (const entry of ALLOWED_LEAGUES) {
    const cMatch = entry.countries.some((c) => stripAccents(c) === countryNorm || countryNorm.includes(stripAccents(c)));
    if (!cMatch) continue;

    const dMatch = entry.divisions.some((div) => {
      const d = stripAccents(div);
      return leagueNorm === d || leagueNorm.startsWith(`${d} -`);
    });
    if (dMatch) return true;
  }
  return false;
}

export function isTennisTournamentAllowed(leagueName, p1, p2) {
  const up = (leagueName || "").toUpperCase();
  if (up.includes("DOUBLES") || up.includes("DOPPIO") || (p1 || "").includes("/") || (p2 || "").includes("/")) {
    return false;
  }
  if (up.includes("ITF")) {
    return false;
  }
  return up.includes("ATP") || up.includes("WTA") || up.includes("CHALLENGER");
}

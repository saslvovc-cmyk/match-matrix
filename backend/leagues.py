"""
MATCH MATRIX - Regole ufficiali filtro Campionati Calcio (da foglio Excel) e Tennis.
Applica un FILTRO STABILE: decide solo inclusione/esclusione, non riordina mai.
"""
import unicodedata

EXCLUDE_KEYWORDS = [
    "WOMEN", "FEMMINILE", "FEMENINA", "FRAUEN", "FEMININ", "VROUWEN", "DAMER", "KVINNER", "NAISET",
    "U17", "U18", "U19", "U20", "U21", "U23", "UNDER 17", "UNDER 18", "UNDER 19", "UNDER 20", "UNDER 21", "UNDER 23",
    "YOUTH", "PRIMAVERA", "RESERVE", "RESERVES", "SUB-17", "SUB-19", "SUB-20", "SUB-21", "SUB-23", "JUNIOR",
    "COPPA", "CUP", "SUPERCOPPA", "SUPERCUP", "SUPER CUP", "TROPHY", "SHIELD", "COUPE", "POKAL", "TAÇA", "BEKER", "KUPA",
    "FRIENDLY", "FRIENDLIES", "AMICHEVOLE", "AMICHEVOLI", "QUALIFIC", "PLAYOFF", "PLAY-OFF", "PLAYOUT",
    "BEACH", "FUTSAL", "INDOOR", "3. LIGA", "SERIE C", "SERIE D", "LEAGUE ONE", "LEAGUE TWO",
    "NATIONAL LEAGUE", "REGIONAL", "OBERLIGA", "REGIONALLIGA", "TERCERA", "PRIMERA RFEF", "SEGUNDA RFEF",
    "SERIE C1", "3. DIVISION", "3RD DIVISION"
]

ALLOWED_LEAGUES = [
    (["FRANCIA", "FRANCE"], ["ligue 1", "ligue 2"]),
    (["GERMANIA", "GERMANY"], ["bundesliga", "2. bundesliga"]),
    (["INGHILTERRA", "ENGLAND"], ["premier league", "championship"]),
    (["ITALIA", "ITALY"], ["serie a", "serie b"]),
    (["OLANDA", "PAESI BASSI", "NETHERLANDS"], ["eredivisie", "eerste divisie"]),
    (["SPAGNA", "SPAIN"], ["laliga", "laliga2", "la liga", "la liga 2"]),
    (["ALGERIA"], ["ligue 1", "ligue 2"]),
    (["ARABIA SAUDITA", "SAUDI ARABIA"], ["saudi pro league", "pro league", "saudi first division", "division 1"]),
    (["ARGENTINA"], ["liga profesional", "primera nacional", "torneo betano"]),
    (["AUSTRIA"], ["bundesliga", "2. liga"]),
    (["BELGIO", "BELGIUM"], ["jupiler pro league", "challenger pro league"]),
    (["BRASILE", "BRAZIL"], ["serie a", "série a", "serie b", "série b", "brasileirao"]),
    (["CANADA"], ["canadian premier league"]),
    (["CILE", "CHILE"], ["primera division", "primera división", "primera b", "liga de primera"]),
    (["CINA", "CHINA"], ["chinese super league", "super league", "china league one", "jia league"]),
    (["COLOMBIA"], ["primera a", "primera b"]),
    (["COSTA RICA"], ["primera division", "primera división", "liga de ascenso"]),
    (["CROAZIA", "CROATIA"], ["hnl", "supersport hnl", "prva nl"]),
    (["DANIMARCA", "DENMARK"], ["superliga", "1st division", "1. division"]),
    (["ECUADOR"], ["ligapro serie a", "ligapro serie b", "liga pro"]),
    (["EMIRATI ARABI UNITI", "UNITED ARAB EMIRATES", "UAE"], ["uae pro league", "pro league", "uae first division", "division 1"]),
    (["FINLANDIA", "FINLAND"], ["veikkausliiga", "ykkosliiga", "ykkösliiga"]),
    (["GIAPPONE", "JAPAN"], ["j1 league", "j2 league"]),
    (["GRECIA", "GREECE"], ["super league", "super league 2"]),
    (["IRAN"], ["persian gulf pro league", "azadegan league"]),
    (["IRLANDA", "IRELAND"], ["premier division", "first division"]),
    (["MESSICO", "MEXICO"], ["liga mx", "liga de expansion mx", "liga de expansión mx"]),
    (["NORVEGIA", "NORWAY"], ["eliteserien", "1. divisjon", "obos-ligaen"]),
    (["PARAGUAY"], ["primera division", "primera división", "copa de primera", "division intermedia", "división intermedia"]),
    (["PERU", "PERÙ"], ["liga 1", "liga 2"]),
    (["POLONIA", "POLAND"], ["ekstraklasa", "i liga", "1. liga"]),
    (["PORTOGALLO", "PORTUGAL"], ["primeira liga", "liga portugal", "liga portugal 2", "ligapro"]),
    (["QATAR"], ["qatar stars league", "stars league", "qatari second division", "second division"]),
    (["REPUBBLICA CECA", "CZECH REPUBLIC", "CZECHIA"], ["czech first league", "chance liga", "1. liga", "czech national football league", "chnl"]),
    (["ROMANIA"], ["superliga", "liga ii", "liga 2"]),
    (["RUSSIA"], ["premier league", "first league", "fnl"]),
    (["SCOZIA", "SCOTLAND"], ["scottish premiership", "premiership", "scottish championship", "championship"]),
    (["SERBIA"], ["superliga", "super liga", "prva liga"]),
    (["SLOVACCHIA", "SLOVAKIA"], ["nike liga", "niké liga", "2. liga"]),
    (["SLOVENIA"], ["prvaliga", "prva liga", "2. snl"]),
    (["COREA DEL SUD", "SOUTH KOREA"], ["k league 1", "k league 2"]),
    (["SVEZIA", "SWEDEN"], ["allsvenskan", "superettan"]),
    (["SVIZZERA", "SWITZERLAND"], ["super league", "challenge league"]),
    (["TUNISIA"], ["ligue professionnelle 1", "ligue professionnelle 2", "ligue 1", "ligue 2"]),
    (["TURCHIA", "TURKEY", "TÜRKIYE"], ["super lig", "süper lig", "1. lig"]),
    (["UCRAINA", "UKRAINE"], ["premier league", "persha liha"]),
    (["URUGUAY"], ["primera division", "primera división", "liga auf", "segunda division", "segunda división"]),
    (["USA", "STATI UNITI", "UNITED STATES"], ["mls", "usl championship"]),
]


def _strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s or "") if unicodedata.category(c) != "Mn")


def is_calcio_league_allowed(country: str, league_name: str) -> bool:
    raw_country = (country or "").strip().upper()
    pure_league = (league_name or "").strip()
    if ":" in pure_league:
        pure_league = pure_league.rsplit(":", 1)[1].strip()

    full_upper = f"{raw_country} {pure_league}".upper()
    if any(kw in full_upper for kw in EXCLUDE_KEYWORDS):
        return False

    c_norm = _strip_accents(raw_country)
    l_norm = _strip_accents(pure_league.lower())

    for countries, divisions in ALLOWED_LEAGUES:
        if not any(_strip_accents(c) == c_norm or _strip_accents(c) in c_norm for c in countries):
            continue
        for div in divisions:
            d = _strip_accents(div)
            if l_norm == d or l_norm.startswith(f"{d} -"):
                return True
    return False


def is_tennis_tournament_allowed(league_name: str, p1: str = "", p2: str = "") -> bool:
    up = (league_name or "").upper()
    if "DOUBLES" in up or "DOPPIO" in up or "/" in (p1 or "") or "/" in (p2 or ""):
        return False
    if "ITF" in up:
        return False
    return ("ATP" in up) or ("WTA" in up) or ("CHALLENGER" in up)

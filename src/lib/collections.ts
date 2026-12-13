/**
 * Collections: hand-picked film lists that no TMDB filter can express
 * ("box-office flops that became favorites"). Discover shows one with
 * `?collection=<id>`, in the list's own order; every other filter and sort
 * still applies. Shared by the client (titles, URL validation) and the server
 * (the films).
 *
 * Films are TMDB movie ids, each checked against TMDB for its title and
 * year. A film TMDB no longer has is skipped.
 */
export interface CollectionDefinition {
  id: string;
  title: string;
  blurb: string;
  /** TMDB movie ids, in the order the list presents them. */
  films: readonly number[];
}

export const COLLECTIONS: readonly CollectionDefinition[] = [
  {
    id: "so-bad-its-good",
    title: "So bad it’s good",
    blurb: "Gloriously, lovably terrible",
    films: [
      17473, // The Room (2003)
      26914, // Troll 2 (1990)
      10513, // Plan 9 from Outer Space (1957)
      10802, // Showgirls (1995)
      415, // Batman & Robin (1997)
      9708, // The Wicker Man (2006)
      40016, // Birdemic: Shock and Terror (2010)
      205321, // Sharknado (2013)
      65374, // Samurai Cop (1991)
      59558, // Miami Connection (1987)
      5491, // Battlefield Earth (2000)
      11667, // Street Fighter (1994)
      10658, // Howard the Duck (1986)
      15660, // Mommie Dearest (1981)
      8645, // The Happening (2008)
      314, // Catwoman (2004)
      536869, // Cats (2019)
      26011, // Hard Ticket to Hawaii (1987)
      43353, // Robot Monster (1953)
    ],
  },
  {
    id: "lost-money-won-hearts",
    title: "Lost money, won hearts",
    blurb: "Box-office flops that became favorites",
    films: [
      1585, // It's a Wonderful Life (1946)
      278, // The Shawshank Redemption (1994)
      630, // The Wizard of Oz (1939)
      15, // Citizen Kane (1941)
      115, // The Big Lebowski (1998)
      10386, // The Iron Giant (1999)
      1542, // Office Space (1999)
      141, // Donnie Darko (2001)
      9693, // Children of Men (2006)
      22538, // Scott Pilgrim vs. the World (2010)
      335984, // Blade Runner 2049 (2017)
      15196, // Clue (1985)
      13597, // Labyrinth (1986)
      6978, // Big Trouble in Little China (1986)
      252, // Willy Wonka & the Chocolate Factory (1971)
      343, // Harold and Maude (1971)
      68, // Brazil (1985)
      3112, // The Night of the Hunter (1955)
      756, // Fantasia (1940)
      9571, // Dazed and Confused (1993)
      49049, // Dredd (2012)
    ],
  },
  {
    id: "hated-on-release",
    title: "Hated on release",
    blurb: "Panned then, beloved now",
    films: [
      1091, // The Thing (1982)
      78, // Blade Runner (1982)
      694, // The Shining (1980)
      426, // Vertigo (1958)
      550, // Fight Club (1999)
      62, // 2001: A Space Odyssey (1968)
      36685, // The Rocky Horror Picture Show (1975)
      11167, // Peeping Tom (1960)
      38985, // Sorcerer (1977)
      10935, // Heaven's Gate (1980)
      841, // Dune (1984)
      10676, // Halloween III: Season of the Witch (1982)
      8413, // Event Horizon (1997)
      563, // Starship Troopers (1997)
      345, // Eyes Wide Shut (1999)
      10439, // Hocus Pocus (1993)
      7459, // Speed Racer (2008)
      19994, // Jennifer's Body (2009)
    ],
  },
  {
    id: "critics-not-crowds",
    title: "Critics loved it. Crowds didn’t.",
    blurb: "Rave reviews, furious opening-night audiences",
    films: [
      381283, // mother! (2017)
      64689, // Killing Them Softly (2012)
      2103, // Solaris (2002)
      418078, // It Comes at Night (2017)
      493922, // Hereditary (2018)
      780609, // Men (2022)
      37707, // Splice (2010)
      310131, // The Witch (2016)
      300668, // Annihilation (2018)
      270303, // It Follows (2015)
      473033, // Uncut Gems (2019)
      530385, // Midsommar (2019)
      8967, // The Tree of Life (2011)
      64690, // Drive (2011)
    ],
  },
  {
    id: "non-english-25",
    title: "The non-English 25",
    blurb: "Essential world cinema, from M to Parasite",
    films: [
      832, // M (1931)
      776, // The Rules of the Game (1939)
      5156, // Bicycle Thieves (1948)
      548, // Rashomon (1950)
      3782, // Ikiru (1952)
      18148, // Tokyo Story (1953)
      346, // Seven Samurai (1954)
      5801, // Pather Panchali (1955)
      490, // The Seventh Seal (1957)
      147, // The 400 Blows (1959)
      269, // Breathless (1960)
      439, // La Dolce Vita (1960)
      422, // 8½ (1963)
      797, // Persona (1966)
      895, // Andrei Rublev (1966)
      17295, // The Battle of Algiers (1966)
      44012, // Jeanne Dielman, 23, quai du Commerce, 1080 Bruxelles (1975)
      1398, // Stalker (1979)
      25237, // Come and See (1985)
      144, // Wings of Desire (1987)
      30017, // Close-Up (1990)
      843, // In the Mood for Love (2000)
      25538, // Yi Yi (2000)
      598, // City of God (2002)
      496243, // Parasite (2019)
    ],
  },
  {
    id: "japan-loves-these",
    title: "Japan loves these",
    blurb: "The biggest hits in Japanese box-office history",
    films: [
      635302, // Demon Slayer: Mugen Train (2020)
      1311031, // Demon Slayer: Infinity Castle (2025)
      129, // Spirited Away (2001)
      597, // Titanic (1997)
      109445, // Frozen (2013)
      372058, // Your Name. (2016)
      900667, // One Piece Film Red (2022)
      671, // Harry Potter and the Philosopher's Stone (2001)
      128, // Princess Mononoke (1997)
      4935, // Howl's Moving Castle (2004)
      1379266, // Kokuho (2025)
      55384, // Bayside Shakedown 2 (2003)
      672, // Harry Potter and the Chamber of Secrets (2002)
      783675, // The First Slam Dunk (2022)
      1209217, // Detective Conan: The Million-Dollar Pentagram (2024)
      19995, // Avatar (2009)
      12429, // Ponyo (2008)
      916224, // Suzume (2022)
      568160, // Weathering with You (2019)
      502356, // The Super Mario Bros. Movie (2023)
      810693, // Jujutsu Kaisen 0 (2021)
      616, // The Last Samurai (2003)
      361743, // Top Gun: Maverick (2022)
      95, // Armageddon (1998)
      330457, // Frozen II (2019)
      424694, // Bohemian Rhapsody (2018)
    ],
  },
  {
    id: "nineties-kids",
    title: "Only ’90s kids know",
    blurb: "Sleepover favorites on well-worn VHS",
    films: [
      771, // Home Alone (1990)
      11528, // The Sandlot (1993)
      15789, // A Goofy Movie (1995)
      2300, // Space Jam (1996)
      10830, // Matilda (1996)
      8844, // Jumanji (1995)
      8839, // Casper (1995)
      879, // Hook (1991)
      788, // Mrs. Doubtfire (1993)
      6878, // Homeward Bound: The Incredible Journey (1993)
      1634, // Free Willy (1993)
      21845, // Rookie of the Year (1993)
      20726, // Little Giants (1994)
      13962, // Blank Check (1994)
      14819, // Heavyweights (1995)
      11011, // Richie Rich (1994)
      11212, // Baby's Day Out (1994)
      15139, // The Pagemaster (1994)
      13225, // FernGully: The Last Rainforest (1992)
      38223, // Harriet the Spy (1996)
      14817, // Good Burger (1997)
      14444, // The Rugrats Movie (1998)
      10228, // Pokémon: The First Movie (1998)
      27850, // Halloweentown (1998)
      35215, // Smart House (1999)
    ],
  },
  {
    id: "sequel-was-better",
    title: "The sequel was better",
    blurb: "Second helpings that beat the first",
    films: [
      240, // The Godfather Part II (1974)
      1891, // The Empire Strikes Back (1980)
      679, // Aliens (1986)
      280, // Terminator 2: Judgment Day (1991)
      155, // The Dark Knight (2008)
      8810, // Mad Max 2 (1981)
      346648, // Paddington 2 (2017)
      863, // Toy Story 2 (1999)
      765, // Evil Dead II (1987)
      229, // Bride of Frankenstein (1935)
      923, // Dawn of the Dead (1978)
      154, // Star Trek II: The Wrath of Khan (1982)
      558, // Spider-Man 2 (2004)
      80, // Before Sunset (2004)
      809, // Shrek 2 (2004)
      36658, // X2 (2003)
      100402, // Captain America: The Winter Soldier (2014)
      353081, // Mission: Impossible - Fallout (2018)
      361743, // Top Gun: Maverick (2022)
      315162, // Puss in Boots: The Last Wish (2022)
      693134, // Dune: Part Two (2024)
    ],
  },
  {
    id: "scarred-us-as-kids",
    title: "Scarred us as kids",
    blurb: "Family films with real teeth",
    films: [
      11837, // Watership Down (1978)
      34584, // The NeverEnding Story (1984)
      13155, // Return to Oz (1985)
      11704, // The Secret of NIMH (1982)
      11639, // The Dark Crystal (1982)
      10166, // The Witches (1990)
      3170, // Bambi (1942)
      12144, // The Land Before Time (1988)
      11497, // All Dogs Go to Heaven (1989)
      19933, // The Brave Little Toaster (1987)
      10895, // Pinocchio (1940)
      11708, // Chitty Chitty Bang Bang (1968)
      927, // Gremlins (1984)
      856, // Who Framed Roger Rabbit (1988)
      10948, // The Fox and the Hound (1981)
      22660, // Old Yeller (1957)
      8587, // The Lion King (1994)
      1265, // Bridge to Terabithia (2007)
      14836, // Coraline (2009)
    ],
  },
];

const BY_ID = new Map(COLLECTIONS.map((c) => [c.id, c]));

/** The collection with this id, if there is one. */
export function collectionById(id: string | null | undefined): CollectionDefinition | null {
  return id ? (BY_ID.get(id) ?? null) : null;
}

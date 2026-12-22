#!/usr/bin/env node
/**
 * Mock TMDB API (v3 subset) for automated tests and offline development.
 *
 * Mirrors the real API's endpoints, parameters, pagination (20/page, max 500
 * pages) and error shapes:
 *   GET /3/movie/popular, /3/discover/movie, /3/search/movie (with year /
 *       primary_release_year), /3/find/:imdb_id?external_source=imdb_id
 *       (a film's IMDb id is "tt" + its id, zero-padded to 7 digits),
 *       /3/movie/:id (append_to_response=credits,videos,recommendations,release_dates,keywords,watch/providers),
 *       /3/movie/:id/watch/providers, /3/movie/:id/recommendations, /3/watch/providers/movie, /3/watch/providers/regions,
 *       /3/genre/movie/list, /3/configuration/languages
 * Auth: ?api_key=test-key  or  Authorization: Bearer test-token
 * Test hooks:
 *   search query "servererror" -> 500, "ratelimitonce" -> 429 once then OK,
 *   movie id 999999 -> 404, GET /__stats -> request counts, /__reset,
 *   /__fail -> every API request returns 503 until /__reset
 *   GET /img/:size/:file.svg -> generated poster/backdrop/profile/provider-logo images
 *
 * Usage: node scripts/mock-tmdb.js [port]   (default 4010, or MOCK_TMDB_PORT)
 */
const http = require("http");

const API_KEY = process.env.MOCK_TMDB_KEY || "test-key";
const BEARER = process.env.MOCK_TMDB_TOKEN || "test-token";

const GENRES = [
  { id: 28, name: "Action" },
  { id: 12, name: "Adventure" },
  { id: 16, name: "Animation" },
  { id: 35, name: "Comedy" },
  { id: 80, name: "Crime" },
  { id: 99, name: "Documentary" },
  { id: 18, name: "Drama" },
  { id: 10751, name: "Family" },
  { id: 14, name: "Fantasy" },
  { id: 36, name: "History" },
  { id: 27, name: "Horror" },
  { id: 10402, name: "Music" },
  { id: 9648, name: "Mystery" },
  { id: 10749, name: "Romance" },
  { id: 878, name: "Science Fiction" },
  { id: 10770, name: "TV Movie" },
  { id: 53, name: "Thriller" },
  { id: 10752, name: "War" },
  { id: 37, name: "Western" },
];

const LANGUAGES = [
  { iso_639_1: "en", english_name: "English", name: "English" },
  { iso_639_1: "fr", english_name: "French", name: "Français" },
  { iso_639_1: "ja", english_name: "Japanese", name: "日本語" },
  { iso_639_1: "ko", english_name: "Korean", name: "한국어/조선말" },
  { iso_639_1: "es", english_name: "Spanish", name: "Español" },
  { iso_639_1: "hi", english_name: "Hindi", name: "हिन्दी" },
  { iso_639_1: "de", english_name: "German", name: "Deutsch" },
  { iso_639_1: "it", english_name: "Italian", name: "Italiano" },
  { iso_639_1: "zh", english_name: "Mandarin", name: "普通话" },
  { iso_639_1: "cn", english_name: "Cantonese", name: "广州话 / 廣州話" },
  { iso_639_1: "xx", english_name: "No Language", name: "No Language" },
  { iso_639_1: "sv", english_name: "Swedish", name: "svenska" },
  { iso_639_1: "da", english_name: "Danish", name: "Dansk" },
  { iso_639_1: "no", english_name: "Norwegian", name: "Norsk" },
  { iso_639_1: "nl", english_name: "Dutch", name: "Nederlands" },
  { iso_639_1: "pl", english_name: "Polish", name: "Polski" },
];

// [id, title, year, genres, lang, runtime, cert, vote, votes, popularity, original_title?]
const CURATED = [
  [603, "The Matrix", 1999, [28, 878], "en", 136, "R", 8.2, 26000, 95],
  [604, "The Matrix Reloaded", 2003, [28, 878, 53], "en", 138, "R", 7.0, 11000, 60],
  [157336, "Interstellar", 2014, [12, 18, 878], "en", 169, "PG-13", 8.4, 36000, 140],
  [27205, "Inception", 2010, [28, 878, 12], "en", 148, "PG-13", 8.4, 37000, 120],
  [238, "The Godfather", 1972, [18, 80], "en", 175, "R", 8.7, 20000, 110],
  [240, "The Godfather Part II", 1974, [18, 80], "en", 202, "R", 8.6, 12000, 70],
  [324857, "Spider-Man: Into the Spider-Verse", 2018, [16, 28, 12, 878], "en", 117, "PG", 8.4, 15000, 90],
  [557, "Spider-Man", 2002, [28, 878], "en", 121, "PG-13", 7.3, 19000, 80],
  [120, "The Lord of the Rings: The Fellowship of the Ring", 2001, [12, 14, 28], "en", 179, "PG-13", 8.4, 25000, 100],
  [121, "The Lord of the Rings: The Two Towers", 2002, [12, 14, 28], "en", 179, "PG-13", 8.4, 21000, 90],
  [122, "The Lord of the Rings: The Return of the King", 2003, [12, 14, 28], "en", 201, "PG-13", 8.5, 23000, 95],
  [1366, "Rocky", 1976, [18], "en", 120, "PG", 7.8, 7000, 40],
  [1367, "Rocky II", 1979, [18], "en", 119, "PG", 7.3, 4000, 30],
  [348, "Alien", 1979, [27, 878], "en", 117, "R", 8.2, 14000, 60],
  [679, "Aliens", 1986, [28, 53, 878], "en", 137, "R", 7.9, 9500, 50],
  [194, "Amélie", 2001, [35, 10749], "fr", 122, "R", 7.9, 11000, 45, "Le Fabuleux Destin d'Amélie Poulain"],
  [496243, "Parasite", 2019, [35, 53, 18], "ko", 133, "R", 8.5, 18000, 85, "기생충"],
  [129, "Spirited Away", 2001, [16, 10751, 14], "ja", 125, "PG", 8.5, 16000, 75, "千と千尋の神隠し"],
  [4935, "Howl's Moving Castle", 2004, [14, 16, 12], "ja", 119, "PG", 8.4, 9000, 55, "ハウルの動く城"],
  [372058, "Your Name.", 2016, [10749, 16, 18], "ja", 106, "PG", 8.5, 11000, 65, "君の名は。"],
  [19404, "Dilwale Dulhania Le Jayenge", 1995, [35, 18, 10749], "hi", 190, null, 8.6, 4400, 30],
  [278, "The Shawshank Redemption", 1994, [18, 80], "en", 142, "R", 8.7, 27000, 115],
  [680, "Pulp Fiction", 1994, [53, 80], "en", 154, "R", 8.5, 28000, 90],
  [13, "Forrest Gump", 1994, [35, 18, 10749], "en", 142, "PG-13", 8.5, 27000, 85],
  [550, "Fight Club", 1999, [18], "en", 139, "R", 8.4, 30000, 80],
  [155, "The Dark Knight", 2008, [18, 28, 80, 53], "en", 152, "PG-13", 8.5, 33000, 130],
  [862, "Toy Story", 1995, [16, 12, 10751, 35], "en", 81, "G", 8.0, 18000, 70],
  [12, "Finding Nemo", 2003, [16, 10751], "en", 100, "G", 7.8, 19000, 70],
  [671, "Harry Potter and the Philosopher's Stone", 2001, [12, 14], "en", 152, "PG", 7.9, 27000, 100],
  [11, "Star Wars", 1977, [12, 28, 878], "en", 121, "PG", 8.2, 20000, 95],
  [1891, "The Empire Strikes Back", 1980, [12, 28, 878], "en", 124, "PG", 8.4, 17000, 75],
  [424, "Schindler's List", 1993, [18, 36, 10752], "en", 195, "R", 8.6, 15000, 50],
  [497, "The Green Mile", 1999, [14, 18, 80], "en", 189, "R", 8.5, 17000, 60],
  [769, "GoodFellas", 1990, [18, 80], "en", 145, "R", 8.5, 12000, 55],
  [389, "12 Angry Men", 1957, [18], "en", 97, null, 8.5, 8000, 35],
  [429, "The Good, the Bad and the Ugly", 1966, [37], "it", 161, "R", 8.5, 8000, 40, "Il buono, il brutto, il cattivo"],
  [372754, "Dune: Part Two", 2024, [878, 12], "en", 167, "PG-13", 8.2, 6000, 300],
  [438631, "Dune", 2021, [878, 12], "en", 155, "PG-13", 7.8, 12000, 150],
  [299534, "Avengers: Endgame", 2019, [12, 878, 28], "en", 181, "PG-13", 8.2, 25000, 160],
  [76341, "Mad Max: Fury Road", 2015, [28, 12, 878], "en", 121, "R", 7.6, 22000, 70],
  [313369, "La La Land", 2016, [35, 18, 10749, 10402], "en", 129, "PG-13", 7.9, 16000, 60],
  [419430, "Get Out", 2017, [9648, 53, 27], "en", 104, "R", 7.6, 16000, 55],
  [530385, "Midsommar", 2019, [27, 18, 9648], "en", 148, "R", 7.1, 7500, 40],
  [1124, "The Prestige", 2006, [18, 9648, 878], "en", 130, "PG-13", 8.2, 15000, 55],
  [77, "Memento", 2000, [9648, 53], "en", 113, "R", 8.2, 9500, 45],
  [244786, "Whiplash", 2014, [18, 10402], "en", 107, "R", 8.4, 14000, 50],
  [508442, "Soul", 2020, [16, 10751, 35, 14], "en", 101, "PG", 8.1, 10000, 60],
  [568124, "Encanto", 2021, [16, 35, 10751, 14], "en", 102, "PG", 7.6, 9000, 70],
  [361743, "Top Gun: Maverick", 2022, [28, 18], "en", 131, "PG-13", 8.2, 8000, 120],
  [545611, "Everything Everywhere All at Once", 2022, [28, 12, 878], "en", 140, "R", 7.8, 6000, 90],
  [872585, "Oppenheimer", 2023, [18, 36], "en", 181, "R", 8.1, 9000, 200],
  [346698, "Barbie", 2023, [35, 12], "en", 114, "PG-13", 7.0, 8000, 180],
  [324786, "Hacksaw Ridge", 2016, [18, 36, 10752], "en", 139, "R", 8.2, 13000, 50],
  [530915, "1917", 2019, [10752, 18, 36], "en", 119, "R", 8.0, 12000, 55],
  [11216, "Cinema Paradiso", 1988, [18, 10749], "it", 155, "R", 8.4, 4000, 25, "Nuovo Cinema Paradiso"],
  [598, "City of God", 2002, [18, 80], "es", 130, "R", 8.4, 7000, 30, "Cidade de Deus"],
  [1417, "Pan's Labyrinth", 2006, [14, 18, 10752], "es", 119, "R", 7.8, 10000, 35, "El laberinto del fauno"],
  [592350, "My Hero Academia: Heroes Rising", 2019, [16, 28, 14], "ja", 104, "PG-13", 8.0, 1500, 20, "僕のヒーローアカデミア THE MOVIE"],
  [5156, "Bicycle Thieves", 1948, [18], "it", 89, null, 8.3, 1900, 15, "Ladri di biciclette"],
  [843, "In the Mood for Love", 2000, [18, 10749], "cn", 98, "PG", 8.1, 2600, 18, "花樣年華"],
  [9470, "Kung Fu Hustle", 2004, [28, 35, 80, 14], "cn", 99, "R", 7.3, 4800, 30, "功夫"],
  [10451, "Eat Drink Man Woman", 1994, [35, 18, 10749], "zh", 123, null, 7.6, 420, 9, "飲食男女"],
  [11830, "Tampopo", 1985, [35], "ja", 115, null, 7.7, 900, 12, "タンポポ"],
  [508965, "Klaus", 2019, [16, 10751, 35], "es", 96, "PG", 8.2, 6000, 40],
  [10681, "WALL·E", 2008, [16, 10751, 878], "en", 98, "G", 8.1, 18000, 60],
  [14160, "Up", 2009, [16, 35, 10751, 12], "en", 96, "PG", 8.0, 19000, 65],
  [578, "Jaws", 1975, [27, 53, 12], "en", 124, "PG", 7.7, 10000, 40],
  [694, "The Shining", 1980, [27, 53], "en", 144, "R", 8.2, 17000, 50],
  [185, "A Clockwork Orange", 1971, [878, 80], "en", 137, "R", 8.2, 12000, 35],
  [62, "2001: A Space Odyssey", 1968, [878, 9648, 12], "en", 149, "G", 8.1, 11000, 40],
  [78, "Blade Runner", 1982, [878, 18, 53], "en", 117, "R", 7.9, 13000, 45],
  [335984, "Blade Runner 2049", 2017, [878, 18], "en", 164, "R", 7.6, 13000, 50],
  [329, "Jurassic Park", 1993, [12, 878], "en", 127, "PG-13", 7.9, 16000, 60],
  [105, "Back to the Future", 1985, [12, 35, 878], "en", 116, "PG", 8.3, 19000, 55],
  [601, "E.T. the Extra-Terrestrial", 1982, [878, 12, 10751, 14], "en", 115, "PG", 7.5, 11000, 35],
  [9806, "The Incredibles", 2004, [28, 12, 16, 10751], "en", 115, "PG", 7.7, 17000, 50],
  [8587, "The Lion King", 1994, [10751, 16, 18], "en", 89, "G", 8.3, 18000, 70],
  [10193, "Toy Story 3", 2010, [16, 10751, 35], "en", 103, "G", 7.8, 14000, 45],
  [637, "Life Is Beautiful", 1997, [35, 18], "it", 116, "PG-13", 8.5, 13000, 40, "La vita è bella"],
  [24428, "The Avengers", 2012, [878, 28, 12], "en", 143, "PG-13", 7.7, 30000, 100],
  [118340, "Guardians of the Galaxy", 2014, [28, 878, 12], "en", 121, "PG-13", 7.9, 27000, 90],
  [284054, "Black Panther", 2018, [28, 12, 878], "en", 134, "PG-13", 7.4, 21000, 80],
  [920, "Cars", 2006, [16, 12, 35, 10751], "en", 117, "G", 7.0, 13000, 45],
  [150540, "Inside Out", 2015, [16, 10751, 12, 18, 35], "en", 95, "PG", 7.9, 21000, 75],
  [1022789, "Inside Out 2", 2024, [16, 10751, 12, 18, 35], "en", 97, "PG", 7.6, 4500, 250],
  // Classics and indies for the cinephile filters and lenses.
  [996, "Double Indemnity", 1944, [80, 18, 53], "en", 107, null, 8.1, 1900, 20],
  [1092, "The Third Man", 1949, [53, 9648], "en", 104, null, 8.0, 1600, 15],
  [599, "Sunset Boulevard", 1950, [18], "en", 110, null, 8.3, 2400, 18],
  [147, "The 400 Blows", 1959, [18], "fr", 99, null, 8.1, 2100, 14, "Les Quatre Cents Coups"],
  [269, "Breathless", 1960, [80, 18], "fr", 90, null, 7.6, 1500, 12, "À bout de souffle"],
  [19, "Metropolis", 1927, [18, 878], "de", 153, null, 8.1, 2600, 20],
  [653, "Nosferatu", 1922, [27, 14], "de", 94, null, 7.7, 1800, 15],
  [376867, "Moonlight", 2016, [18], "en", 111, "R", 7.4, 7000, 35],
  [493922, "Hereditary", 2018, [27, 9648, 53], "en", 127, "R", 7.3, 8000, 40],
  [391713, "Lady Bird", 2017, [35, 18], "en", 94, "R", 7.3, 8500, 30],
  [670, "Oldboy", 2003, [18, 53, 9648], "ko", 120, "R", 8.3, 8500, 40, "올드보이"],
  [11423, "Memories of Murder", 2003, [80, 18, 53], "ko", 132, null, 8.1, 3800, 22, "살인의 추억"],
];

// Films reachable only by id (/3/movie/:id), not in discover or search
// results: some of the films in the built-in Editor's Choice lists, so their
// movie pages open. Same fields as CURATED.
const LISTED_ONLY = [
  [17473, "The Room", 2003, [18, 10749], "en", 99, "R", 3.9, 1100, 6],
  [26914, "Troll 2", 1990, [27, 35, 14], "en", 95, "PG-13", 3.4, 700, 4],
  [771, "Home Alone", 1990, [35, 10751], "en", 103, "PG", 7.4, 11000, 30],
  [15789, "A Goofy Movie", 1995, [16, 10751, 35], "en", 78, "G", 7.0, 2000, 12],
  [346, "Seven Samurai", 1954, [28, 18], "ja", 207, null, 8.5, 3700, 20, "七人の侍"],
  [18148, "Tokyo Story", 1953, [18], "ja", 136, null, 8.2, 1000, 10, "東京物語"],
];

// People: [id, name, known_for_department, popularity]
const PEOPLE = [
  [525, "Christopher Nolan", "Directing", 30],
  [608, "Hayao Miyazaki", "Directing", 22],
  [1776, "Francis Ford Coppola", "Directing", 18],
  [9340, "Lana Wachowski", "Directing", 12],
  [9339, "Lilly Wachowski", "Directing", 10],
  [108, "Peter Jackson", "Directing", 16],
  [138, "Quentin Tarantino", "Directing", 25],
  [1032, "Martin Scorsese", "Directing", 24],
  [240, "Stanley Kubrick", "Directing", 21],
  [578, "Ridley Scott", "Directing", 19],
  [137427, "Denis Villeneuve", "Directing", 26],
  [21684, "Bong Joon-ho", "Directing", 20],
  [12453, "Wong Kar-wai", "Directing", 14],
  [488, "Steven Spielberg", "Directing", 28],
  [4385, "Sergio Leone", "Directing", 11],
  [3776, "Vittorio De Sica", "Directing", 6],
  [2710, "James Cameron", "Directing", 20],
  [10828, "Guillermo del Toro", "Directing", 17],
  [1145520, "Ari Aster", "Directing", 13],
  [291263, "Jordan Peele", "Directing", 15],
  [136495, "Damien Chazelle", "Directing", 14],
  [45400, "Greta Gerwig", "Directing", 18],
  [1215572, "Barry Jenkins", "Directing", 9],
  [10099, "Park Chan-wook", "Directing", 12],
  [11962, "Billy Wilder", "Directing", 8],
  [10790, "Carol Reed", "Directing", 4],
  [1650, "François Truffaut", "Directing", 7],
  [3776001, "Jean-Luc Godard", "Directing", 9],
  [68, "Fritz Lang", "Directing", 6],
  [19983, "F. W. Murnau", "Directing", 4],
  [10491, "Jean-Pierre Jeunet", "Directing", 7],
  [1383612, "Daniel Kwan", "Directing", 10],
  [1383613, "Daniel Scheinert", "Directing", 9],
  [151, "Roger Deakins", "Camera", 12],
  [17207, "Hoyte van Hoytema", "Camera", 9],
  [11114, "Wally Pfister", "Camera", 7],
  [9039, "Christopher Doyle", "Camera", 6],
  [947, "Hans Zimmer", "Sound", 25],
  [491, "John Williams", "Sound", 22],
  [1259, "Ennio Morricone", "Sound", 15],
  [1258, "Joe Hisaishi", "Sound", 14],
  [6193, "Leonardo DiCaprio", "Acting", 60],
  [1158, "Al Pacino", "Acting", 40],
  [380, "Robert De Niro", "Acting", 45],
  [6384, "Keanu Reeves", "Acting", 50],
  [10297, "Matthew McConaughey", "Acting", 35],
  [3894, "Christian Bale", "Acting", 42],
  [2037, "Cillian Murphy", "Acting", 48],
  [1190668, "Timothée Chalamet", "Acting", 70],
  [10205, "Sigourney Weaver", "Acting", 30],
  [20738, "Song Kang-ho", "Acting", 18],
  [1337, "Tony Leung Chiu-wai", "Acting", 16],
  [1338, "Maggie Cheung", "Acting", 12],
  [3, "Harrison Ford", "Acting", 38],
  [8691, "Zoe Saldaña", "Acting", 33],
];
const PERSON = new Map(PEOPLE.map(([id, name, department, popularity]) => [id, { id, name, department, popularity }]));

// Credits per movie: director, writer, dp (cinematography), music, editor, cast [[id, character]].
const CREDITS = {
  27205: { director: [525], writer: [525], dp: [11114], music: [947], cast: [[6193, "Dom Cobb"], [2037, "Robert Fischer"]] },
  157336: { director: [525], writer: [525], dp: [17207], music: [947], cast: [[10297, "Cooper"]] },
  155: { director: [525], writer: [525], dp: [11114], music: [947], cast: [[3894, "Bruce Wayne"], [2037, "Dr. Jonathan Crane"]] },
  1124: { director: [525], writer: [525], dp: [11114], cast: [[3894, "Alfred Borden"]] },
  77: { director: [525], writer: [525], dp: [11114] },
  872585: { director: [525], writer: [525], dp: [17207], cast: [[2037, "J. Robert Oppenheimer"]] },
  129: { director: [608], writer: [608], music: [1258] },
  4935: { director: [608], writer: [608], music: [1258] },
  238: { director: [1776], writer: [1776], cast: [[1158, "Michael Corleone"]] },
  240: { director: [1776], writer: [1776], cast: [[1158, "Michael Corleone"], [380, "Vito Corleone"]] },
  603: { director: [9340, 9339], writer: [9340, 9339], cast: [[6384, "Neo"]] },
  604: { director: [9340, 9339], writer: [9340, 9339], cast: [[6384, "Neo"]] },
  120: { director: [108], writer: [108] },
  121: { director: [108], writer: [108] },
  122: { director: [108], writer: [108] },
  680: { director: [138], writer: [138] },
  769: { director: [1032], cast: [[380, "James Conway"]] },
  694: { director: [240], writer: [240] },
  185: { director: [240], writer: [240] },
  62: { director: [240], writer: [240] },
  348: { director: [578], cast: [[10205, "Ripley"]] },
  78: { director: [578], cast: [[3, "Rick Deckard"]] },
  438631: { director: [137427], writer: [137427], music: [947], cast: [[1190668, "Paul Atreides"]] },
  372754: { director: [137427], writer: [137427], music: [947], cast: [[1190668, "Paul Atreides"]] },
  335984: { director: [137427], dp: [151], music: [947], cast: [[3, "Rick Deckard"]] },
  530915: { dp: [151] },
  496243: { director: [21684], writer: [21684], cast: [[20738, "Kim Ki-taek"]] },
  11423: { director: [21684], writer: [21684], cast: [[20738, "Park Doo-man"]] },
  843: { director: [12453], writer: [12453], dp: [9039], cast: [[1337, "Chow Mo-wan"], [1338, "Su Li-zhen"]] },
  578: { director: [488], music: [491] },
  329: { director: [488], music: [491] },
  601: { director: [488], music: [491] },
  424: { director: [488], music: [491] },
  11: { music: [491], cast: [[3, "Han Solo"]] },
  1891: { music: [491], cast: [[3, "Han Solo"]] },
  429: { director: [4385], music: [1259] },
  11216: { music: [1259] },
  5156: { director: [3776] },
  679: { director: [2710], cast: [[10205, "Ripley"]] },
  1417: { director: [10828], writer: [10828] },
  530385: { director: [1145520], writer: [1145520] },
  493922: { director: [1145520], writer: [1145520] },
  419430: { director: [291263], writer: [291263] },
  313369: { director: [136495], writer: [136495] },
  244786: { director: [136495], writer: [136495] },
  391713: { director: [45400], writer: [45400] },
  346698: { director: [45400], writer: [45400] },
  376867: { director: [1215572], writer: [1215572] },
  670: { director: [10099], writer: [10099] },
  996: { director: [11962], writer: [11962] },
  599: { director: [11962], writer: [11962] },
  1092: { director: [10790] },
  147: { director: [1650], writer: [1650] },
  269: { director: [3776001], writer: [3776001, 1650] },
  19: { director: [68], writer: [68] },
  653: { director: [19983] },
  194: { director: [10491], writer: [10491] },
  545611: { director: [1383612, 1383613], writer: [1383612, 1383613] },
  299534: { cast: [[8691, "Gamora"]] },
  118340: { cast: [[8691, "Gamora"]] },
};

// Keywords: [id, name] and the curated movies tagged with each.
const KEYWORDS = [
  [207268, "neo-noir", [78, 335984, 77, 680, 155, 670]],
  [9807, "film noir", [996, 1092, 599]],
  [156218, "french new wave", [147, 269]],
  [10183, "independent film", [376867, 391713, 545611, 530385, 493922, 244786]],
  [34117, "cult film", [185, 78, 550, 680, 653]],
  [4565, "dystopia", [603, 604, 78, 335984, 185, 19]],
  [10683, "coming of age", [391713, 376867, 147, 129]],
  [4344, "musical", [313369]],
  [9715, "superhero", [557, 24428, 118340, 284054, 299534, 324857]],
  [818, "based on novel or book", [238, 240, 120, 121, 122, 671, 424, 497, 185, 694, 278, 438631, 372754]],
  [9882, "space", [157336, 62, 11, 1891, 10681]],
  [14544, "surrealism", [545611, 62]],
  [9672, "based on true story", [424, 324786, 872585]],
  [4379, "time travel", [105, 157336]],
  [10391, "mafia", [238, 240, 769]],
  [155477, "silent film", [19, 653]],
  [1416, "black and white", [389, 424, 5156, 996, 1092, 599, 19, 653, 269, 147]],
  [9748, "revenge", [670, 429]],
];
const KEYWORD = new Map(KEYWORDS.map(([id, name]) => [id, { id, name }]));

// Companies: [id, name, origin_country, curated movie ids]
const COMPANIES = [
  // A namesake with no films, found first, as on TMDB.
  [293354, "A24", "GB", []],
  [41077, "A24", "US", [376867, 391713, 545611, 530385, 493922]],
  [10342, "Studio Ghibli", "JP", [129, 4935]],
  [174, "Warner Bros. Pictures", "US", [603, 604, 155, 27205, 157336, 1124, 438631, 372754]],
  [4, "Paramount Pictures", "US", [238, 240, 157336, 361743]],
  [12, "New Line Cinema", "US", [120, 121, 122]],
  [3, "Pixar", "US", [862, 12, 10681, 14160, 9806, 920, 150540, 1022789, 508442, 10193]],
  [2, "Walt Disney Pictures", "US", [8587, 568124]],
  [33, "Universal Pictures", "US", [578, 329, 601, 105, 419430, 872585]],
  [1, "Lucasfilm Ltd.", "US", [11, 1891]],
  [420, "Marvel Studios", "US", [24428, 118340, 284054, 299534]],
  [4399, "CJ Entertainment", "KR", [496243, 670, 11423]],
  [3172, "Blumhouse Productions", "US", [419430]],
  [9195, "Les Films du Carrosse", "FR", [147]],
  [882, "Toho", "JP", []],
  [127929, "Searchlight Pictures", "US", []],
  [43, "Fox Searchlight Pictures", "US", []],
  [10146, "Focus Features", "US", []],
  [13184, "Annapurna Pictures", "US", []],
];
const COMPANY = new Map(COMPANIES.map(([id, name, origin_country]) => [id, { id, name, origin_country }]));

const COUNTRIES = [
  ["US", "United States of America"], ["GB", "United Kingdom"], ["FR", "France"], ["JP", "Japan"], ["KR", "South Korea"],
  ["IT", "Italy"], ["DE", "Germany"], ["ES", "Spain"], ["IN", "India"], ["BR", "Brazil"], ["MX", "Mexico"], ["HK", "Hong Kong"],
  ["SE", "Sweden"], ["NZ", "New Zealand"], ["AU", "Australia"], ["CN", "China"], ["IR", "Iran"], ["DK", "Denmark"],
];
const COUNTRY_OVERRIDES = {
  129: ["JP"], 4935: ["JP"], 372058: ["JP"], 592350: ["JP"], 496243: ["KR"], 670: ["KR"], 11423: ["KR"],
  194: ["FR"], 147: ["FR"], 269: ["FR"], 429: ["IT", "ES"], 11216: ["IT", "FR"], 5156: ["IT"], 637: ["IT"],
  19404: ["IN"], 598: ["BR"], 1417: ["ES", "MX"], 843: ["HK"], 19: ["DE"], 653: ["DE"], 530915: ["GB", "US"],
  62: ["GB", "US"], 671: ["GB", "US"], 508965: ["ES"], 76341: ["AU", "US"], 120: ["NZ", "US"], 121: ["NZ", "US"], 122: ["NZ", "US"],
  1092: ["GB"], 185: ["GB", "US"], 9470: ["HK", "CN"], 10451: ["TW"],
};
const COUNTRY_BY_LANGUAGE = { fr: "FR", ja: "JP", ko: "KR", es: "ES", hi: "IN", de: "DE", it: "IT", sv: "SE", cn: "HK", zh: "CN" };

// Watch providers (JustWatch data in the real API): [id, name, kind, regions or null = everywhere].
// kind: stream = subscription (flatrate), free, ads, store = rent and buy.
const PROVIDERS = [
  [8, "Netflix", "stream", null],
  [9, "Amazon Prime Video", "stream", null],
  [337, "Disney Plus", "stream", null],
  [1899, "Max", "stream", ["US"]],
  [15, "Hulu", "stream", ["US"]],
  [350, "Apple TV+", "stream", null],
  [258, "Criterion Channel", "stream", ["US", "CA"]],
  [11, "MUBI", "stream", null],
  [99, "Shudder", "stream", ["US", "GB", "CA"]],
  [191, "Kanopy", "free", ["US", "GB", "CA", "AU"]],
  [73, "Tubi TV", "ads", ["US", "CA", "AU", "MX"]],
  [300, "Pluto TV", "ads", null],
  [2, "Apple TV", "store", null],
  [10, "Amazon Video", "store", null],
  [3, "Google Play Movies", "store", null],
];
const PROVIDER = new Map(PROVIDERS.map(([id, name, kind, regions], index) => [id, { id, name, kind, regions, priority: index }]));
const WATCH_REGIONS = [
  ["US", "United States of America"], ["GB", "United Kingdom"], ["CA", "Canada"], ["FR", "France"], ["DE", "Germany"],
  ["JP", "Japan"], ["KR", "South Korea"], ["IN", "India"], ["AU", "Australia"], ["ES", "Spain"], ["IT", "Italy"], ["MX", "Mexico"],
];
const providerIn = (id, region) => {
  const p = PROVIDER.get(id);
  return p && (!p.regions || p.regions.includes(region));
};
// Hand-picked offers for movies the tests rely on: { region: { flatrate, free, ads, rent, buy } }.
const OFFER_OVERRIDES = {
  27205: { US: { flatrate: [8, 1899], rent: [2, 10], buy: [2, 10, 3] }, GB: { flatrate: [9], rent: [2] } },
  843: { US: { flatrate: [258, 11], free: [191], buy: [2] }, GB: { flatrate: [11] } },
  496243: { US: { flatrate: [15], rent: [2, 10] }, KR: { flatrate: [8] } },
  1092: { US: { flatrate: [258], free: [191], ads: [73] }, GB: { free: [191] } },
  155: { US: { flatrate: [1899], rent: [2, 10, 3] } },
  129: { US: { flatrate: [1899] }, GB: { flatrate: [8] }, JP: { rent: [2] } },
  // Nowhere to stream in the US; streaming in India.
  19404: { IN: { flatrate: [8] } },
};

/** Generated cast/crew ids live in their own range so they never collide with PEOPLE. */
const GENERIC_PERSON_BASE = 800000000;

const ADJ = ["Silent", "Crimson", "Hidden", "Last", "Golden", "Broken", "Midnight", "Electric", "Lost", "Northern", "Paper", "Velvet", "Iron", "Glass", "Wild", "Secret", "Burning", "Frozen", "Distant", "Little"];
const NOUN = ["Harbor", "Garden", "Signal", "Orchard", "Kingdom", "Horizon", "Echo", "River", "Summer", "Theory", "Empire", "Lantern", "Voyage", "Season", "Machine", "Island", "Letter", "Frontier", "Mirror", "Orbit"];
const LANGS = ["en", "en", "en", "en", "fr", "ja", "ko", "es", "hi", "de", "it", "sv"];
const CERTS = ["G", "PG", "PG-13", "R", "NC-17", null];

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function fromTuple([id, title, year, genre_ids, lang, runtime, cert, vote, votes, popularity, original]) {
  return {
    id,
    title,
    original_title: original || title,
    year,
    genre_ids,
    original_language: lang,
    runtime,
    certification: cert,
    vote_average: vote,
    vote_count: votes,
    popularity,
  };
}

function buildMovies() {
  const movies = CURATED.map(fromTuple);
  const rand = rng(42);
  let id = 900000;
  for (const a of ADJ) {
    for (const n of NOUN) {
      if (rand() < 0.5) continue;
      const genre = GENRES[Math.floor(rand() * GENRES.length)].id;
      const second = GENRES[Math.floor(rand() * GENRES.length)].id;
      movies.push({
        id: id++,
        title: `The ${a} ${n}`,
        original_title: `The ${a} ${n}`,
        year: 1950 + Math.floor(rand() * 76),
        genre_ids: Array.from(new Set([genre, second])),
        original_language: LANGS[Math.floor(rand() * LANGS.length)],
        runtime: 75 + Math.floor(rand() * 110),
        certification: CERTS[Math.floor(rand() * CERTS.length)],
        vote_average: Math.round((3 + rand() * 6.5) * 10) / 10,
        vote_count: Math.floor(rand() * 20000),
        popularity: Math.round(rand() * 900) / 10,
      });
    }
  }
  return movies.map((m, index) => {
    const month = String(1 + (m.id % 12)).padStart(2, "0");
    const day = String(1 + (m.id % 28)).padStart(2, "0");
    return {
      ...m,
      // A few entries intentionally have missing fields, like real TMDB data.
      release_date: index % 37 === 5 ? "" : `${m.year}-${month}-${day}`,
      poster_path: index % 23 === 7 ? null : `/p${m.id}.svg`,
      backdrop_path: index % 11 === 3 ? null : `/b${m.id}.svg`,
      overview: index % 29 === 4 ? "" : `${m.title} is a ${m.year} film. A mock overview used for automated testing.`,
    };
  });
}

const MOVIES = buildMovies();
const LISTED = LISTED_ONLY.map(fromTuple).map((m) => ({
  ...m,
  release_date: `${m.year}-06-15`,
  poster_path: `/p${m.id}.svg`,
  backdrop_path: `/b${m.id}.svg`,
  overview: `${m.title} is a ${m.year} film. A mock overview used for automated testing.`,
}));
/** Every film, including those only reachable by id. */
const ALL_MOVIES = [...MOVIES, ...LISTED];
const BY_ID = new Map(ALL_MOVIES.map((m) => [m.id, m]));
for (const m of ALL_MOVIES) {
  m.keyword_ids = KEYWORDS.filter(([, , ids]) => ids.includes(m.id)).map(([id]) => id);
  m.company_ids = COMPANIES.filter(([, , , ids]) => ids.includes(m.id)).map(([id]) => id);
  m.origin_country = COUNTRY_OVERRIDES[m.id] || [COUNTRY_BY_LANGUAGE[m.original_language] || (m.id % 5 === 0 ? "GB" : "US")];
}

/** Offers for a movie in a region: { flatrate, free, ads, rent, buy } (provider ids), or null for none. */
function computeOffers(m, region) {
  const override = OFFER_OVERRIDES[m.id];
  if (override) return override[region] || null;
  const rand = rng(m.id * 31 + region.charCodeAt(0) * 7 + region.charCodeAt(1));
  if (rand() < 0.25) return null;
  const pick = (kind, chance, max) => {
    const pool = PROVIDERS.filter(([id, , k]) => k === kind && providerIn(id, region)).map(([id]) => id);
    const out = [];
    for (const id of pool) if (out.length < max && rand() < chance) out.push(id);
    return out;
  };
  const stores = pick("store", 0.7, 3);
  const offers = { flatrate: pick("stream", 0.2, 2), free: pick("free", 0.15, 1), ads: pick("ads", 0.2, 2), rent: stores, buy: stores };
  return Object.values(offers).some((list) => list.length) ? offers : null;
}
const OFFERS = new Map(ALL_MOVIES.map((m) => [m.id, new Map(WATCH_REGIONS.map(([code]) => [code, computeOffers(m, code)]))]));

function providerEntry(id, region) {
  const p = PROVIDER.get(id);
  return { logo_path: `/v${id}.svg`, provider_id: id, provider_name: p.name, display_priority: p.priority };
}

/** The `results` object of /movie/:id/watch/providers: only regions with offers, only non-empty lists. */
function watchResults(m) {
  const results = {};
  for (const [region, offers] of OFFERS.get(m.id) || []) {
    if (!offers) continue;
    const entry = { link: `https://www.themoviedb.org/movie/${m.id}/watch?locale=${region}` };
    for (const kind of ["flatrate", "free", "ads", "rent", "buy"]) {
      if (offers[kind] && offers[kind].length) entry[kind] = offers[kind].map((id) => providerEntry(id, region));
    }
    results[region] = entry;
  }
  return results;
}

const stats = { total: 0, byPath: {} };
const rateLimited = new Set();
let failAll = false;

function fold(text) {
  return String(text)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function summary(m) {
  return {
    adult: false,
    backdrop_path: m.backdrop_path,
    genre_ids: m.genre_ids,
    id: m.id,
    original_language: m.original_language,
    original_title: m.original_title,
    overview: m.overview,
    popularity: m.popularity,
    poster_path: m.poster_path,
    release_date: m.release_date,
    title: m.title,
    video: false,
    vote_average: m.vote_average,
    vote_count: m.vote_count,
  };
}

function paginate(list, page) {
  const totalResults = list.length;
  const totalPages = Math.min(500, Math.ceil(totalResults / 20));
  return { page, results: list.slice((page - 1) * 20, page * 20).map(summary), total_pages: totalPages, total_results: totalResults };
}

function sortBy(list, key) {
  const [field, dir] = (key || "popularity.desc").split(".");
  const sign = dir === "asc" ? 1 : -1;
  const value = (m) =>
    field === "primary_release_date" || field === "release_date"
      ? m.release_date || (sign === 1 ? "9999" : "0000")
      : field === "title" || field === "original_title"
        ? m[field].toLowerCase()
        : m[field] ?? 0;
  return [...list].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va < vb) return -1 * sign;
    if (va > vb) return 1 * sign;
    return a.id - b.id;
  });
}

/** Every credit of a movie: [{ person, job, department, character? }]. */
function movieCredits(m) {
  const c = CREDITS[m.id] || {};
  const crew = [];
  const add = (ids, job, department) => (ids || []).forEach((id) => crew.push({ person: PERSON.get(id), job, department }));
  add(c.director, "Director", "Directing");
  add(c.writer, "Screenplay", "Writing");
  add(c.dp, "Director of Photography", "Camera");
  add(c.music, "Original Music Composer", "Sound");
  add(c.editor, "Editor", "Editing");
  if (!c.director) crew.push({ person: { id: GENERIC_PERSON_BASE + m.id * 10 + 8, name: `Director of ${m.title}` }, job: "Director", department: "Directing" });
  if (!c.writer) crew.push({ person: { id: GENERIC_PERSON_BASE + m.id * 10 + 9, name: `Writer of ${m.title}` }, job: "Screenplay", department: "Writing" });
  const cast = (c.cast || []).map(([id, character]) => ({ person: PERSON.get(id), character }));
  for (let i = cast.length; i < 8; i++) {
    cast.push({ person: { id: GENERIC_PERSON_BASE + m.id * 10 + i, name: `Actor ${i + 1} ${m.title.split(" ")[0]}` }, character: `Role ${i + 1}`, generic: i });
  }
  return { cast, crew };
}

function personMovieCredits(personId) {
  const cast = [];
  const crew = [];
  for (const m of MOVIES) {
    if (!CREDITS[m.id] && personId < GENERIC_PERSON_BASE) continue;
    const credits = movieCredits(m);
    credits.cast.forEach((entry, order) => {
      if (entry.person.id === personId) cast.push({ ...summary(m), character: entry.character, order, credit_id: `c${m.id}-${personId}` });
    });
    credits.crew.forEach((entry) => {
      if (entry.person.id === personId) crew.push({ ...summary(m), job: entry.job, department: entry.department, credit_id: `w${m.id}-${personId}-${entry.job}` });
    });
  }
  return { id: personId, cast, crew };
}

function personById(id) {
  if (PERSON.has(id)) return PERSON.get(id);
  if (id >= GENERIC_PERSON_BASE) {
    const movie = BY_ID.get(Math.floor((id - GENERIC_PERSON_BASE) / 10));
    if (movie) {
      const credits = movieCredits(movie);
      const entry = [...credits.cast, ...credits.crew].find((e) => e.person.id === id);
      if (entry) return { id, name: entry.person.name, department: entry.job ? "Directing" : "Acting", popularity: 1 };
    }
  }
  return null;
}

function matchesName(name, query) {
  const tokens = fold(query).split(" ").filter(Boolean);
  const words = fold(name).split(" ");
  return tokens.length > 0 && tokens.every((t) => words.some((w) => w.startsWith(t)));
}

function discover(q) {
  let list = MOVIES;
  const genres = q.get("with_genres");
  if (genres) {
    const all = genres.includes(",");
    const ids = genres.split(/[,|]/).map(Number);
    list = list.filter((m) => (all ? ids.every((g) => m.genre_ids.includes(g)) : ids.some((g) => m.genre_ids.includes(g))));
  }
  const gte = q.get("primary_release_date.gte");
  const lte = q.get("primary_release_date.lte");
  if (gte) list = list.filter((m) => m.release_date && m.release_date >= gte);
  if (lte) list = list.filter((m) => m.release_date && m.release_date <= lte);
  const vGte = q.get("vote_average.gte");
  if (vGte) list = list.filter((m) => m.vote_average >= Number(vGte));
  const vLte = q.get("vote_average.lte");
  if (vLte) list = list.filter((m) => m.vote_average <= Number(vLte));
  const cGte = q.get("vote_count.gte");
  if (cGte) list = list.filter((m) => m.vote_count >= Number(cGte));
  const lang = q.get("with_original_language");
  if (lang) {
    // A pipe-separated list matches any of the languages, as on TMDB.
    const langs = lang.split("|");
    list = list.filter((m) => langs.includes(m.original_language));
  }
  const rGte = q.get("with_runtime.gte");
  if (rGte) list = list.filter((m) => m.runtime >= Number(rGte));
  const rLte = q.get("with_runtime.lte");
  if (rLte) list = list.filter((m) => m.runtime <= Number(rLte));
  const cert = q.get("certification");
  if (cert && q.get("certification_country") === "US") list = list.filter((m) => m.certification === cert);
  const without = q.get("without_genres");
  if (without) {
    const ids = without.split(/[,|]/).map(Number);
    list = list.filter((m) => !ids.some((g) => m.genre_ids.includes(g)));
  }
  const cLte = q.get("vote_count.lte");
  if (cLte) list = list.filter((m) => m.vote_count <= Number(cLte));
  const country = q.get("with_origin_country");
  if (country) {
    const codes = country.split("|");
    list = list.filter((m) => m.origin_country.some((c) => codes.includes(c)));
  }
  const keywords = q.get("with_keywords");
  if (keywords) {
    const all = keywords.includes(",");
    const ids = keywords.split(/[,|]/).map(Number);
    list = list.filter((m) => (all ? ids.every((k) => m.keyword_ids.includes(k)) : ids.some((k) => m.keyword_ids.includes(k))));
  }
  const companies = q.get("with_companies");
  if (companies) {
    const all = companies.includes(",");
    const ids = companies.split(/[,|]/).map(Number);
    list = list.filter((m) => (all ? ids.every((c) => m.company_ids.includes(c)) : ids.some((c) => m.company_ids.includes(c))));
  }
  const watchProviders = q.get("with_watch_providers");
  const monetization = q.get("with_watch_monetization_types");
  if (watchProviders || monetization) {
    // Like TMDB, the watch filters only apply together with watch_region.
    const region = q.get("watch_region");
    if (region) {
      const ids = watchProviders ? watchProviders.split(/[,|]/).map(Number) : null;
      const kinds = monetization ? monetization.split(/[,|]/) : ["flatrate", "free", "ads", "rent", "buy"];
      list = list.filter((m) => {
        const offers = OFFERS.get(m.id)?.get(region);
        if (!offers) return false;
        const offered = new Set(kinds.flatMap((k) => offers[k] || []));
        return ids ? ids.some((id) => offered.has(id)) : offered.size > 0;
      });
    }
  }
  for (const [param, kinds] of [["with_cast", ["cast"]], ["with_crew", ["crew"]], ["with_people", ["cast", "crew"]]]) {
    const value = q.get(param);
    if (!value) continue;
    const ids = value.split(/[,|]/).map(Number);
    list = list.filter((m) => {
      const credits = movieCredits(m);
      const present = new Set(kinds.flatMap((k) => credits[k].map((e) => e.person.id)));
      return ids.some((id) => present.has(id));
    });
  }
  return sortBy(list, q.get("sort_by"));
}

function search(query) {
  const tokens = fold(query).split(" ").filter(Boolean);
  if (!tokens.length) return [];
  const matches = MOVIES.filter((m) => {
    const words = `${fold(m.title)} ${fold(m.original_title)}`.split(" ");
    return tokens.every((t, i) => words.some((w) => (i === tokens.length - 1 ? w.startsWith(t) : w === t || w.startsWith(t))));
  });
  const q = fold(query);
  return matches.sort((a, b) => {
    const score = (m) => (fold(m.title) === q ? 3 : fold(m.title).startsWith(q) ? 2 : 1);
    return score(b) - score(a) || b.popularity - a.popularity;
  });
}

/** Films "like" this one: others sharing a genre, in catalogue order. */
function recommendationsFor(m, max) {
  return MOVIES.filter((o) => o.id !== m.id && o.genre_ids.some((g) => m.genre_ids.includes(g))).slice(0, max);
}

function details(m, append) {
  const parts = new Set((append || "").split(","));
  const body = {
    ...summary(m),
    genres: m.genre_ids.map((id) => GENRES.find((g) => g.id === id)).filter(Boolean),
    runtime: m.runtime,
    tagline: m.id % 3 === 0 ? `Every ${m.title.split(" ").pop()} has a story.` : "",
    status: "Released",
    budget: m.id % 4 === 0 ? 0 : 1000000 * ((m.id % 150) + 5),
    revenue: m.id % 5 === 0 ? 0 : 1000000 * ((m.id % 900) + 10),
    homepage: m.id % 2 === 0 ? `https://example.com/movies/${m.id}` : "",
    imdb_id: `tt${String(m.id).padStart(7, "0")}`,
    spoken_languages: [{ english_name: (LANGUAGES.find((l) => l.iso_639_1 === m.original_language) || {}).english_name || "English", iso_639_1: m.original_language, name: "" }],
    origin_country: m.origin_country,
    production_countries: m.origin_country.map((code) => ({ iso_3166_1: code, name: (COUNTRIES.find(([c]) => c === code) || [code, code])[1] })),
    production_companies: m.company_ids.map((id) => ({ id, name: COMPANY.get(id).name, logo_path: null, origin_country: COMPANY.get(id).origin_country })),
  };
  if (parts.has("credits")) {
    const credits = movieCredits(m);
    body.credits = {
      cast: credits.cast.map((e, i) => ({ id: e.person.id, name: e.person.name, character: e.character, order: i, profile_path: i % 3 === 2 ? null : `/c${m.id * 10 + i}.svg` })),
      crew: credits.crew.map((e) => ({ id: e.person.id, name: e.person.name, job: e.job, department: e.department, profile_path: null })),
    };
  }
  if (parts.has("keywords")) {
    body.keywords = { keywords: m.keyword_ids.map((id) => KEYWORD.get(id)) };
  }
  if (parts.has("videos")) {
    body.videos = { results: m.id % 2 === 0 ? mockVideos(m) : [] };
  }
  if (parts.has("recommendations")) {
    const recs = recommendationsFor(m, 8);
    body.recommendations = { page: 1, results: recs.map(summary), total_pages: 1, total_results: recs.length };
  }
  if (parts.has("release_dates")) {
    body.release_dates = { results: m.certification ? [{ iso_3166_1: "US", release_dates: [{ certification: m.certification, type: 3, release_date: `${m.release_date}T00:00:00.000Z` }] }] : [] };
  }
  if (parts.has("watch/providers")) body["watch/providers"] = { results: watchResults(m) };
  return body;
}

function providerLogo(id) {
  const p = PROVIDER.get(id);
  const hue = (id * 67) % 360;
  const initials = (p ? p.name : "TV").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).replace(/[<>&"]/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="92" height="92" viewBox="0 0 92 92"><rect width="92" height="92" rx="18" fill="hsl(${hue},60%,35%)"/><text x="50%" y="60%" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="34" font-weight="700" fill="#fff">${initials}</text></svg>`;
}

function svgImage(file, size) {
  const logo = /^v(\d+)\.svg$/.exec(file);
  if (logo) return providerLogo(Number(logo[1]));
  const match = /^([pbc])(\d+)\.svg$/.exec(file);
  const kind = match ? match[1] : "p";
  const id = match ? Number(match[2]) : 0;
  const movie = BY_ID.get(kind === "c" ? Math.floor(id / 10) : id);
  const hue = (id * 47) % 360;
  const w = kind === "b" ? 1280 : 500;
  const h = kind === "b" ? 720 : 750;
  const label = (kind === "c" ? "Cast" : movie ? movie.title : "Movie").replace(/[<>&"]/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue},55%,42%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},60%,18%)"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><text x="50%" y="${kind === "b" ? 55 : 62}%" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="${kind === "b" ? 64 : 40}" font-weight="700" fill="rgba(255,255,255,0.92)">${label.length > 22 ? label.slice(0, 21) + "…" : label}</text><text x="50%" y="${kind === "b" ? 66 : 70}%" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="22" fill="rgba(255,255,255,0.7)">${movie ? movie.year : size}</text></svg>`;
}

/** TMDB's videos for a film: even ids have an official trailer and a teaser (11-character YouTube keys), odd ids none. */
function mockVideos(m) {
  if (m.id % 2 !== 0) return [];
  const padded = String(m.id).padStart(10, "0");
  return [
    { key: `t${padded}`, site: "YouTube", type: "Trailer", name: "Official Trailer", official: true, iso_639_1: "en", published_at: "2024-01-10T00:00:00.000Z" },
    { key: `s${padded}`, site: "YouTube", type: "Teaser", name: "Teaser", official: false, iso_639_1: "en", published_at: "2023-12-01T00:00:00.000Z" },
  ];
}

/** Stand-in for YouTube's search.list: needs key=test-youtube-key (key=quota-exceeded answers 403 like an exhausted quota). */
function youtubeSearch(url, res) {
  const key = url.searchParams.get("key");
  if (key === "quota-exceeded") {
    return send(res, 403, { error: { code: 403, message: "The request cannot be completed because you have exceeded your quota.", errors: [{ reason: "quotaExceeded", domain: "youtube.quota" }] } });
  }
  if (key !== "test-youtube-key") return send(res, 400, { error: { code: 400, message: "API key not valid.", errors: [{ reason: "keyInvalid" }] } });
  const q = (url.searchParams.get("q") || "").replace(/\s+official trailer$/i, "");
  const match = /^(.*?)\s+(\d{4})$/.exec(q);
  const title = match ? match[1] : q;
  const year = match ? match[2] : "";
  let hash = 0;
  for (const ch of q) hash = (hash * 31 + ch.charCodeAt(0)) % 1000000007;
  const id = (prefix) => `${prefix}${String(hash).padStart(10, "0")}`;
  return send(res, 200, {
    items: [
      { id: { kind: "youtube#video", videoId: id("y") }, snippet: { title: `${title} (${year}) Official Trailer`, channelTitle: "Mock Pictures", publishedAt: `${year || "2024"}-03-01T00:00:00Z` } },
      { id: { kind: "youtube#video", videoId: id("r") }, snippet: { title: `${title} REACTION`, channelTitle: "Some Fan", publishedAt: `${year || "2024"}-03-02T00:00:00Z` } },
    ],
  });
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json;charset=utf-8", ...headers });
  res.end(JSON.stringify(body));
}

function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname;
  if (path === "/__stats") return send(res, 200, stats);
  if (path === "/__reset") {
    stats.total = 0;
    stats.byPath = {};
    rateLimited.clear();
    failAll = false;
    return send(res, 200, { ok: true });
  }
  if (path === "/__fail") {
    failAll = true;
    return send(res, 200, { ok: true });
  }
  const img = /^\/img\/(w\d+|original)\/([\w.-]+)$/.exec(path);
  if (img) {
    res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400", "Access-Control-Allow-Origin": "*" });
    return res.end(svgImage(img[2], img[1]));
  }
  if (path === "/youtube/v3/search") return youtubeSearch(url, res);
  if (!path.startsWith("/3/")) return send(res, 404, { success: false, status_code: 34, status_message: "The resource you requested could not be found." });

  stats.total++;
  stats.byPath[path] = (stats.byPath[path] || 0) + 1;
  if (failAll) return send(res, 503, { success: false, status_code: 9, status_message: "Service offline: This service is temporarily offline, try again later." });
  const auth = req.headers.authorization;
  if (url.searchParams.get("api_key") !== API_KEY && auth !== `Bearer ${BEARER}`) {
    return send(res, 401, { status_code: 7, status_message: "Invalid API key: You must be granted a valid key.", success: false });
  }
  const page = Number(url.searchParams.get("page") || 1);
  if (!Number.isInteger(page) || page < 1 || page > 500) {
    return send(res, 400, { success: false, status_code: 22, status_message: "Invalid page: Pages start at 1 and max at 500. They are expected to be an integer." });
  }

  if (path === "/3/genre/movie/list") return send(res, 200, { genres: GENRES });
  if (path === "/3/configuration/languages") return send(res, 200, LANGUAGES);
  if (path === "/3/configuration/countries") {
    return send(res, 200, COUNTRIES.map(([iso_3166_1, english_name]) => ({ iso_3166_1, english_name, native_name: english_name })));
  }
  if (path === "/3/search/person") {
    const query = url.searchParams.get("query") || "";
    const found = PEOPLE.map(([id]) => PERSON.get(id))
      .filter((p) => matchesName(p.name, query))
      .sort((a, b) => b.popularity - a.popularity)
      .map((p) => ({
        id: p.id,
        name: p.name,
        original_name: p.name,
        known_for_department: p.department,
        popularity: p.popularity,
        profile_path: p.id % 2 ? `/c${p.id}.svg` : null,
        known_for: [...personMovieCredits(p.id).crew, ...personMovieCredits(p.id).cast].slice(0, 3).map((m) => ({ ...m, media_type: "movie" })),
      }));
    return send(res, 200, { page, results: found.slice((page - 1) * 20, page * 20), total_pages: Math.max(1, Math.ceil(found.length / 20)), total_results: found.length });
  }
  if (path === "/3/search/keyword") {
    const query = fold(url.searchParams.get("query") || "");
    const found = KEYWORDS.map(([id, name]) => ({ id, name })).filter((k) => query && fold(k.name).includes(query));
    found.sort((a, b) => (fold(a.name) === query ? -1 : 0) - (fold(b.name) === query ? -1 : 0));
    return send(res, 200, { page, results: found.slice(0, 20), total_pages: 1, total_results: found.length });
  }
  if (path === "/3/search/company") {
    const query = url.searchParams.get("query") || "";
    const found = COMPANIES.map(([id, name, origin_country]) => ({ id, name, origin_country, logo_path: null })).filter((c) => matchesName(c.name, query));
    return send(res, 200, { page, results: found.slice(0, 20), total_pages: 1, total_results: found.length });
  }
  const person = /^\/3\/person\/(\d+)(\/movie_credits)?$/.exec(path);
  if (person) {
    const found = personById(Number(person[1]));
    if (!found) return send(res, 404, { success: false, status_code: 34, status_message: "The resource you requested could not be found." });
    if (person[2]) return send(res, 200, personMovieCredits(found.id));
    return send(res, 200, { id: found.id, name: found.name, known_for_department: found.department, popularity: found.popularity, profile_path: null, biography: "" });
  }
  const keyword = /^\/3\/keyword\/(\d+)$/.exec(path);
  if (keyword) {
    const found = KEYWORD.get(Number(keyword[1]));
    return found ? send(res, 200, found) : send(res, 404, { success: false, status_code: 34, status_message: "The resource you requested could not be found." });
  }
  const company = /^\/3\/company\/(\d+)$/.exec(path);
  if (company) {
    const found = COMPANY.get(Number(company[1]));
    return found ? send(res, 200, { ...found, logo_path: null, headquarters: "", description: "" }) : send(res, 404, { success: false, status_code: 34, status_message: "The resource you requested could not be found." });
  }
  if (path === "/3/watch/providers/regions") {
    return send(res, 200, { results: WATCH_REGIONS.map(([iso_3166_1, english_name]) => ({ iso_3166_1, english_name, native_name: english_name })) });
  }
  if (path === "/3/watch/providers/movie") {
    const region = url.searchParams.get("watch_region");
    const known = !region || WATCH_REGIONS.some(([code]) => code === region);
    const results = known
      ? PROVIDERS.filter(([id]) => !region || providerIn(id, region)).map(([id, name], index) => ({
          display_priorities: Object.fromEntries(WATCH_REGIONS.filter(([code]) => providerIn(id, code)).map(([code]) => [code, index])),
          display_priority: index,
          logo_path: `/v${id}.svg`,
          provider_name: name,
          provider_id: id,
        }))
      : [];
    return send(res, 200, { results });
  }
  const recommended = /^\/3\/movie\/(\d+)\/recommendations$/.exec(path);
  if (recommended) {
    const movie = BY_ID.get(Number(recommended[1]));
    if (!movie) return send(res, 404, { success: false, status_code: 34, status_message: "The resource you requested could not be found." });
    const recs = recommendationsFor(movie, 20);
    return send(res, 200, { page: 1, results: recs.map(summary), total_pages: 1, total_results: recs.length });
  }
  const watch = /^\/3\/movie\/(\d+)\/watch\/providers$/.exec(path);
  if (watch) {
    const movie = BY_ID.get(Number(watch[1]));
    if (!movie) return send(res, 404, { success: false, status_code: 34, status_message: "The resource you requested could not be found." });
    return send(res, 200, { id: movie.id, results: watchResults(movie) });
  }
  if (path === "/3/movie/popular") return send(res, 200, paginate(sortBy(MOVIES, "popularity.desc"), page));
  if (path === "/3/discover/movie") return send(res, 200, paginate(discover(url.searchParams), page));
  if (path === "/3/search/movie") {
    const query = url.searchParams.get("query") || "";
    if (query === "servererror") return send(res, 500, { success: false, status_code: 11, status_message: "Internal error: Something went wrong, contact TMDB." });
    if (query === "ratelimitonce" && !rateLimited.has(query)) {
      rateLimited.add(query);
      return send(res, 429, { success: false, status_code: 25, status_message: "Your request count (#) is over the allowed limit of (40)." }, { "Retry-After": "1" });
    }
    // year: any release that year; primary_release_year: the first release.
    // The mock has one release date per film, so both filter by it.
    const year = Number(url.searchParams.get("primary_release_year") || url.searchParams.get("year")) || null;
    const found = search(query).filter((m) => !year || (m.release_date || "").startsWith(`${year}-`));
    return send(res, 200, paginate(found, page));
  }
  const find = /^\/3\/find\/([^/]+)$/.exec(path);
  if (find) {
    const empty = { movie_results: [], person_results: [], tv_results: [], tv_episode_results: [], tv_season_results: [] };
    const imdb = /^tt(\d{5,10})$/.exec(decodeURIComponent(find[1]));
    if (url.searchParams.get("external_source") !== "imdb_id" || !imdb) return send(res, 200, empty);
    const movie = BY_ID.get(Number(imdb[1]));
    return send(res, 200, movie ? { ...empty, movie_results: [summary(movie)] } : empty);
  }
  const videos = /^\/3\/movie\/(\d+)\/videos$/.exec(path);
  if (videos) {
    const movie = BY_ID.get(Number(videos[1]));
    if (!movie) return send(res, 404, { success: false, status_code: 34, status_message: "The resource you requested could not be found." });
    return send(res, 200, { id: movie.id, results: mockVideos(movie) });
  }
  const detail = /^\/3\/movie\/(\d+)$/.exec(path);
  if (detail) {
    const movie = BY_ID.get(Number(detail[1]));
    if (!movie) return send(res, 404, { success: false, status_code: 34, status_message: "The resource you requested could not be found." });
    return send(res, 200, details(movie, url.searchParams.get("append_to_response")));
  }
  return send(res, 404, { success: false, status_code: 34, status_message: "The resource you requested could not be found." });
}

function startMockTmdb(port = 0) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

module.exports = { startMockTmdb, MOVIES, LISTED, GENRES, PEOPLE, KEYWORDS, COMPANIES, PROVIDERS, OFFERS };

if (require.main === module) {
  const port = Number(process.argv[2] || process.env.MOCK_TMDB_PORT || 4010);
  startMockTmdb(port).then(() => console.log(`Mock TMDB listening on http://127.0.0.1:${port} (key: ${API_KEY})`));
}

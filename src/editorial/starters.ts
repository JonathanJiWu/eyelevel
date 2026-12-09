/**
 * Starter drafts for Editor's Choice, offered in the editor portal. Nothing
 * here is public until an editor creates a draft from it, reviews it and
 * publishes it.
 *
 * Film data (TMDB ids, posters, backdrops) was looked up on TMDB and checked
 * against each title and year; "depicts" and "note" are the editor's text.
 */
import type { EditorialContent } from "@/src/data/types";

export interface StarterList extends EditorialContent {
  slug: string;
}

const WORLD_WAR_II: StarterList = {
  slug: "world-war-ii-in-cinema",
  title: "World War II in Cinema",
  kicker: "A chronological history",
  dek: "Films arranged by when their stories take place, from the broken peace of the 1920s to the reckoning of the 1950s: the politics that lit the fuse, the front lines, occupation and resistance, the Holocaust, the home fronts and the long aftermath, told from every side. Watch them in order and they become one long history of the war.",
  curator: "",
  coverMovieId: 374720,
  sections: [
    {
      id: "the-long-fuse",
      title: "The Long Fuse",
      period: "1918–1939",
      note: "The peace after 1918 never held. Economic ruin, the rise of fascism in Germany, Italy and Japan, a civil war in Spain and the politics of appeasement lit a fuse long before September 1939.",
      films: [
        { movieId: 149870, title: "The Wind Rises", year: 2013, releaseDate: "2013-07-20", posterPath: "/jfwSexzlIzaOgxP9A8bTA6t8YYb.jpg", backdropPath: "/938lqhAQaO3hmLg44VbUR7OqlMs.jpg", genreIds: [16, 18, 36, 10749], voteAverage: 7.8, originalLanguage: "ja", depicts: "1918–1945 · Japan", note: "Miyazaki’s portrait of Jiro Horikoshi, the engineer who designed the Zero fighter: a dreamer of beautiful machines in a country arming for war." },
        { movieId: 11911, title: "Mephisto", year: 1981, releaseDate: "1981-02-11", posterPath: "/SNJoUTU8PSxQlj3RkrwYGOQPyj.jpg", backdropPath: "/ncO9pjB0PZ603Tp1LgbNpkeUxzL.jpg", genreIds: [18], voteAverage: 7.3, originalLanguage: "de", depicts: "1920s–1936 · Germany", note: "An ambitious actor bargains his way to the top of the Nazi-run stage. István Szabó’s study of the compromises that let a dictatorship flourish." },
        { movieId: 42006, title: "Red Sorghum", year: 1988, releaseDate: "1988-10-10", posterPath: "/2CP2eazEBKJ3njm4HM63pMfs5tW.jpg", backdropPath: "/4bjVA2NrkrdNPPpKUt7eR2P3xlf.jpg", genreIds: [18, 10749, 36], voteAverage: 7.4, originalLanguage: "zh", depicts: "1920s–1930s · Shandong", note: "Zhang Yimou’s first film follows a sorghum-wine distillery in rural China until Japanese troops arrive and the story turns to atrocity and resistance." },
        { movieId: 10784, title: "Cabaret", year: 1972, releaseDate: "1972-02-13", posterPath: "/fMhOeJ2TvuY46iYGmsowhgRXfnr.jpg", backdropPath: "/yInvVRrCmEypIt5hm0WvXkjxsQX.jpg", genreIds: [10402, 10749, 18], voteAverage: 7.4, originalLanguage: "en", depicts: "1931 · Berlin", note: "Inside the Kit Kat Klub, Weimar Berlin dances while the Nazis gain ground outside. “Tomorrow Belongs to Me” is still the most chilling song in any musical." },
        { movieId: 41876, title: "The Damned", year: 1969, releaseDate: "1969-10-30", posterPath: "/ncrB07xLfGzbw10JE1vjQ7gQIT8.jpg", backdropPath: "/2pEegRXaVCdRYFp0b2CucFhILDn.jpg", genreIds: [18, 36], voteAverage: 7.3, originalLanguage: "it", depicts: "1933–34 · Germany", note: "A family of steel magnates tears itself apart to win favour with the new regime. Visconti’s operatic decline climaxes in the Night of the Long Knives." },
        { movieId: 38884, title: "Land and Freedom", year: 1995, releaseDate: "1995-04-07", posterPath: "/u5QRqW0vFYMHFzeQJ4oFgJtu5Xp.jpg", backdropPath: "/nKGVLehRRJt2UK2Hn9JvNAzd4C6.jpg", genreIds: [10752, 18, 36], voteAverage: 7.3, originalLanguage: "en", depicts: "1936–37 · Spain", note: "An unemployed Liverpudlian joins a militia to fight Franco in the war that rehearsed the world war, and watches the left turn on itself. Ken Loach at his angriest." },
        { movieId: 1245, title: "The Remains of the Day", year: 1993, releaseDate: "1993-11-05", posterPath: "/uDGDtqSvuch324WnM7Ukdp1bCAQ.jpg", backdropPath: "/vFhxd3Z1zaV3Yu5XLpvWzSxJCe8.jpg", genreIds: [18, 10749], voteAverage: 7.4, originalLanguage: "en", depicts: "1930s · England", note: "A butler’s perfect devotion to a lord who courts Nazi Germany: appeasement seen from below stairs." },
        { movieId: 21345, title: "City of Life and Death", year: 2009, releaseDate: "2009-04-22", posterPath: "/xY6OUM2aRCmmq1ySTg2eu5rVmcq.jpg", backdropPath: "/bUxiZrkdLbDAV89ICbKNsuvnfu4.jpg", genreIds: [18, 36, 10752], voteAverage: 7.4, originalLanguage: "zh", depicts: "1937 · Nanjing", note: "The fall of Nanjing and the massacre that followed, filmed in stark black and white from both Chinese and Japanese points of view." },
        { movieId: 8416, title: "The Conformist", year: 1971, releaseDate: "1971-01-29", posterPath: "/nLJjFRqIJAK8qz0OKYnpKCblZNK.jpg", backdropPath: "/xKhnjQA5wrAUaopEKegdKD3Yi26.jpg", genreIds: [18], voteAverage: 7.6, originalLanguage: "it", depicts: "1938 · Rome and Paris", note: "A man desperate to be normal joins Mussolini’s secret police and is sent to Paris to kill his old professor. Bertolucci and the cinematographer Vittorio Storaro at their most seductive." },
        { movieId: 914, title: "The Great Dictator", year: 1940, releaseDate: "1940-10-15", posterPath: "/nhMXB8GTdswYMCL9nepDZymJCOr.jpg", backdropPath: "/c8Pi8F1FzpNebtgXcSjC9nWCdSW.jpg", genreIds: [35, 10752], voteAverage: 8.3, originalLanguage: "en", depicts: "1930s · a satire", note: "Chaplin lampooned Hitler while Europe was already at war, then stepped out of character to plead for humanity in the closing speech." },
        { movieId: 4789, title: "The Garden of the Finzi-Continis", year: 1970, releaseDate: "1970-12-04", posterPath: "/qHDATOZMoiJjfy2bb1xEFFPzkuG.jpg", backdropPath: "/bMTBDpipkszdWcY9U9lRTVy4zh9.jpg", genreIds: [18, 36], voteAverage: 7.0, originalLanguage: "it", depicts: "1938–43 · Ferrara", note: "A wealthy Jewish family retreats behind its garden walls as Mussolini’s racial laws close in. Vittorio De Sica’s elegy for a world that believed it was safe." },
        { movieId: 45269, title: "The King's Speech", year: 2010, releaseDate: "2010-11-26", posterPath: "/pVNKXVQFukBaCz6ML7GH3kiPlQP.jpg", backdropPath: "/m4MGxxEgAMqIX9x8MCg5pYeyYjU.jpg", genreIds: [18, 36], voteAverage: 7.7, originalLanguage: "en", depicts: "1925–1939 · Britain", note: "A prince with a stammer becomes king and has to find his voice in time to tell an empire it is at war." },
      ],
    },
    {
      id: "blitzkrieg",
      title: "Blitzkrieg",
      period: "1939–1941",
      note: "Germany and the Soviet Union carve up Poland. France falls in six weeks, the British army escapes from Dunkirk, London is bombed night after night and the war moves out into the Atlantic.",
      films: [
        { movieId: 198, title: "To Be or Not to Be", year: 1942, releaseDate: "1942-03-06", posterPath: "/dDQRpEoyjHT4fzw9cNklIvZuXYg.jpg", backdropPath: "/28vvMlh490bxipmhkbYTQissiof.jpg", genreIds: [35, 10752, 10749], voteAverage: 7.8, originalLanguage: "en", depicts: "1939 · Warsaw", note: "A troupe of Warsaw actors outwits the Gestapo in Ernst Lubitsch’s daring comedy, released while the occupation it mocks was still going on." },
        { movieId: 423, title: "The Pianist", year: 2002, releaseDate: "2002-09-17", posterPath: "/2hFvxCCWrTmCYwfy7yum0GKRi3Y.jpg", backdropPath: "/c0fB9xk7D1aVb3Bg2rk2SVJcGn.jpg", genreIds: [18, 10752], voteAverage: 8.4, originalLanguage: "en", depicts: "1939–45 · Warsaw", note: "Władysław Szpilman survives the ghetto, two uprisings and the ruins of Warsaw. Roman Polański, a survivor of the Kraków ghetto, films it without consolation." },
        { movieId: 13614, title: "Katyn", year: 2007, releaseDate: "2007-09-21", posterPath: "/g9yyF5zC2pel0gG6vxlVpkDgZgC.jpg", backdropPath: "/Pbr2ImzoDbE8CdGyencQpdEOdw.jpg", genreIds: [18, 36, 10752], voteAverage: 6.7, originalLanguage: "pl", depicts: "1939–40 · Poland", note: "Andrzej Wajda’s film about the Soviet massacre of Polish officers in 1940, a crime in which his own father was killed." },
        { movieId: 399404, title: "Darkest Hour", year: 2017, releaseDate: "2017-11-22", posterPath: "/xa6G3aKlysQeVg9wOb0dRcIGlWu.jpg", backdropPath: "/6prkTmEEsB3f9hhKBzUePLe27b2.jpg", genreIds: [18, 36], voteAverage: 7.4, originalLanguage: "en", depicts: "May 1940 · London", note: "Churchill’s first weeks as prime minister, as France collapses and members of his own cabinet press for peace talks with Hitler." },
        { movieId: 374720, title: "Dunkirk", year: 2017, releaseDate: "2017-07-19", posterPath: "/b4Oe15CGLL61Ped0RAS9JpqdmCt.jpg", backdropPath: "/pTwF9hLkqAtuOqXMdOyPwz4AgnI.jpg", genreIds: [10752, 28, 36], voteAverage: 7.5, originalLanguage: "en", depicts: "May–June 1940 · France", note: "The evacuation from the beaches, told on land, at sea and in the air as three clocks running at different speeds." },
        { movieId: 5000, title: "Forbidden Games", year: 1952, releaseDate: "1952-05-09", posterPath: "/nby91GNVXQAv1NmKvqlpEEdhcMQ.jpg", backdropPath: "/iNkgF4uBzcFTrY3NN6JrlCD5Ho.jpg", genreIds: [18, 10752], voteAverage: 7.7, originalLanguage: "fr", depicts: "June 1940 · France", note: "Orphaned when German planes strafe the refugees fleeing Paris, a little girl and a farm boy build a secret cemetery for animals." },
        { movieId: 32054, title: "Hope and Glory", year: 1987, releaseDate: "1987-09-03", posterPath: "/4xE9oW222uiaJwMWqAdGQw4puOX.jpg", backdropPath: "/7PktT8qvNEvGi7iTa5FEjG5DzJA.jpg", genreIds: [18, 10752, 10751], voteAverage: 6.9, originalLanguage: "en", depicts: "1939–41 · London", note: "John Boorman remembers the Blitz as the best time of his childhood, when bombed-out houses were the finest playgrounds in the world." },
        { movieId: 387, title: "Das Boot", year: 1981, releaseDate: "1981-09-17", posterPath: "/hNfAYNCMRthp9iruF5Q6S1z4bVA.jpg", backdropPath: "/zzzhbZnSPMOON9uGt0LsdUJWYoC.jpg", genreIds: [18, 36, 10752], voteAverage: 8.1, originalLanguage: "de", depicts: "1941 · the Atlantic", note: "A U-boat patrol in the Battle of the Atlantic: weeks of boredom and stale air, then terror under the depth charges." },
      ],
    },
    {
      id: "a-world-at-war",
      title: "A World at War",
      period: "1941–1943",
      note: "Germany invades the Soviet Union, Japan attacks Pearl Harbor and sweeps across Asia and the Pacific, and the war becomes truly global, from Stalingrad to Guadalcanal.",
      films: [
        { movieId: 38360, title: "The Cranes Are Flying", year: 1957, releaseDate: "1957-10-12", posterPath: "/foXYOdXEJ0rvtTDo4LLnsUnvPLB.jpg", backdropPath: "/r6bIGLFJ2ml9L970RNpuwDyb4Af.jpg", genreIds: [18, 10749, 10752], voteAverage: 7.9, originalLanguage: "ru", depicts: "1941–45 · Soviet Union", note: "Lovers are parted on the day Germany invades. Mikhail Kalatozov’s swooping camera made the Soviet home front unforgettable, and the film won the Palme d’Or." },
        { movieId: 289, title: "Casablanca", year: 1943, releaseDate: "1943-01-15", posterPath: "/lGCEKlJo2CnWydQj7aamY7s1S7Q.jpg", backdropPath: "/87wqeMeUeMRLjsE1IWNKJcPlpuC.jpg", genreIds: [18, 10749], voteAverage: 8.1, originalLanguage: "en", depicts: "December 1941 · Morocco", note: "Refugees, exit visas and a saloon keeper who sticks his neck out for nobody, until he does." },
        { movieId: 11165, title: "Tora! Tora! Tora!", year: 1970, releaseDate: "1970-01-26", posterPath: "/c311sN931DixuZRer0JGYCwpx9N.jpg", backdropPath: "/z2mntgw06VvPybd1YlNBi5prg7N.jpg", genreIds: [10752, 36, 18], voteAverage: 7.2, originalLanguage: "en", depicts: "December 1941 · Pearl Harbor", note: "The road to Pearl Harbor and the attack itself, told from both sides by American and Japanese film-makers." },
        { movieId: 10110, title: "Empire of the Sun", year: 1987, releaseDate: "1987-12-09", posterPath: "/gEaCzjwHoPgyQFcwHql7o5YLHAU.jpg", backdropPath: "/xt7boIC763DdceVQIGJdnmKlDVu.jpg", genreIds: [18, 36, 10752], voteAverage: 7.5, originalLanguage: "en", depicts: "1941–45 · Shanghai", note: "A British boy is separated from his parents when Japan seizes Shanghai and comes of age in an internment camp. From J. G. Ballard’s account of his own childhood." },
        { movieId: 25905, title: "The Shop on Main Street", year: 1965, releaseDate: "1965-06-24", posterPath: "/pOjsOzPzYrCFsMsatKxAwYzIeCg.jpg", backdropPath: "/dpa5PiYGIvkjeMTcBG9VD4bQOjg.jpg", genreIds: [18, 10752], voteAverage: 7.1, originalLanguage: "sk", depicts: "1942 · Slovakia", note: "A timid carpenter is made the “Aryan controller” of an old Jewish widow’s button shop: a comedy that turns to tragedy when the deportations begin." },
        { movieId: 8741, title: "The Thin Red Line", year: 1998, releaseDate: "1998-12-23", posterPath: "/seMydAaoxQP6F0xbE1jOcTmn5Jr.jpg", backdropPath: "/hsDyfAk2ml82IrpPC4AHvxvuTsn.jpg", genreIds: [18, 36, 10752], voteAverage: 7.4, originalLanguage: "en", depicts: "1942–43 · Guadalcanal", note: "Terrence Malick’s battle for Guadalcanal keeps turning away from the fighting, to the grass, the light and the soldiers’ inner voices." },
        { movieId: 50183, title: "The Ascent", year: 1977, releaseDate: "1977-04-02", posterPath: "/nbGyTnH1TREKgZXLxEJNnDVohYC.jpg", backdropPath: "/A2IJUMyMJZCowjWq32GWqLcEmg9.jpg", genreIds: [18, 10752], voteAverage: 7.9, originalLanguage: "ru", depicts: "1942 · Belarus", note: "Two partisans searching for food in the snow are captured by the Germans. Larisa Shepitko’s stark parable of faith and betrayal." },
        { movieId: 11101, title: "Stalingrad", year: 1993, releaseDate: "1993-01-20", posterPath: "/hEHmXFMOBJv5c6Gd5m6mDiLAxsy.jpg", backdropPath: "/mo2O5ESdB7PWnY3OBS9jjvjeskB.jpg", genreIds: [18, 36, 10752], voteAverage: 7.3, originalLanguage: "de", depicts: "1942–43 · Stalingrad", note: "German soldiers go from leave in the Italian sun to encirclement and frozen collapse on the Volga." },
        { movieId: 826, title: "The Bridge on the River Kwai", year: 1957, releaseDate: "1957-10-11", posterPath: "/7paXMt2e3Tr5dLmEZOGgFEn2Vo7.jpg", backdropPath: "/cGi9obHiooPoNR4JX72L9RooeOY.jpg", genreIds: [18, 36, 10752], voteAverage: 7.8, originalLanguage: "en", depicts: "1943 · Burma", note: "British prisoners build a railway bridge for their Japanese captors, and their colonel takes too much pride in the work." },
      ],
    },
    {
      id: "occupation-and-genocide",
      title: "Occupation, Resistance, Genocide",
      period: "1942–1944",
      note: "Across occupied Europe people collaborated, resisted, hid, informed and endured, while Nazi Germany murdered six million Jews.",
      films: [
        { movieId: 8996, title: "Europa Europa", year: 1990, releaseDate: "1990-11-14", posterPath: "/CCaA0tjLNjwFfi34XsouCy9Lm6.jpg", backdropPath: "/puTxjGPJALnjxXsO2k5OEHzf1ME.jpg", genreIds: [36, 18, 10752], voteAverage: 7.2, originalLanguage: "de", depicts: "1938–45 · Germany and the Soviet Union", note: "A Jewish teenager survives by passing as an “Aryan” German, first in the Wehrmacht, then at an elite Hitler Youth school. From the life of Solomon Perel." },
        { movieId: 424, title: "Schindler's List", year: 1993, releaseDate: "1993-12-15", posterPath: "/sF1U4EUQS8YHUYjNl3pMGNIQyr0.jpg", backdropPath: "/zb6fM1CX41D9rF9hdgclu0peUmy.jpg", genreIds: [18, 36, 10752], voteAverage: 8.6, originalLanguage: "en", depicts: "1939–45 · Kraków", note: "A Nazi Party member and war profiteer ends up saving more than a thousand Jewish workers from the camps." },
        { movieId: 1716, title: "The Last Metro", year: 1980, releaseDate: "1980-09-17", posterPath: "/t8KMFg9PiD9GSIHXlzast2WhZex.jpg", backdropPath: "/u97pGlftKRNbUn0jOoQgIobSBvb.jpg", genreIds: [18, 10749, 10752], voteAverage: 7.2, originalLanguage: "fr", depicts: "1942 · Paris", note: "A Montmartre theatre carries on under the occupation while its Jewish director hides in the cellar. François Truffaut with Catherine Deneuve and Gérard Depardieu." },
        { movieId: 15383, title: "Army of Shadows", year: 1969, releaseDate: "1969-09-10", posterPath: "/aqNZWM9bspt8zaDvVRIRiWxRVJ7.jpg", backdropPath: "/8tuIe9tMGsD47cgWdjux4aqdAaq.jpg", genreIds: [18, 53], voteAverage: 7.9, originalLanguage: "fr", depicts: "1942–43 · France", note: "Jean-Pierre Melville, himself a veteran of the Resistance, films it as cold, frightened and merciless: safe houses, betrayals and executions." },
        { movieId: 2117, title: "Sophie Scholl: The Final Days", year: 2005, releaseDate: "2005-02-13", posterPath: "/aAbxubEzowWJNBWYG82wXcKuzZP.jpg", backdropPath: "/4co3a3mx5BgoHCmJUPAI03MDOWy.jpg", genreIds: [18, 36], voteAverage: 7.1, originalLanguage: "de", depicts: "February 1943 · Munich", note: "The last days of the White Rose resistance student, from her arrest for distributing leaflets to her trial and execution." },
        { movieId: 31442, title: "Ivan's Childhood", year: 1962, releaseDate: "1962-05-09", posterPath: "/trY9ADhXgSExH3DLlFhV5C8aDtw.jpg", backdropPath: "/vC7RVvliGGxuiZKbcHSmGZHxNsF.jpg", genreIds: [18, 10752], voteAverage: 7.8, originalLanguage: "ru", depicts: "1940s · Eastern Front", note: "A boy whose family has been killed slips across the lines on scouting missions for the Red Army. Andrei Tarkovsky’s first feature." },
        { movieId: 25237, title: "Come and See", year: 1985, releaseDate: "1985-10-17", posterPath: "/qNbMsKVzigERgJUbwf8pKyZogpb.jpg", backdropPath: "/3Na31ta8vDuKOgQuPLdSZLs8bCB.jpg", genreIds: [18, 10752, 27, 36], voteAverage: 8.2, originalLanguage: "ru", depicts: "1943 · Belarus", note: "A boy digs a rifle out of the sand to join the partisans and witnesses the destruction of his world. Perhaps the most harrowing war film ever made." },
        { movieId: 467244, title: "The Zone of Interest", year: 2023, releaseDate: "2023-12-15", posterPath: "/hUu9zyZmDd8VZegKi1iK1Vk0RYS.jpg", backdropPath: "/pnTSOKcYnvdpQNQElAtJM1rWOxH.jpg", genreIds: [18, 36, 10752], voteAverage: 7.0, originalLanguage: "en", depicts: "1943–44 · Auschwitz", note: "The camp commandant’s family tends its garden on the other side of the wall. You hear everything and see nothing." },
        { movieId: 307, title: "Rome, Open City", year: 1945, releaseDate: "1945-10-08", posterPath: "/ijGV4v8JxgbNzgEhqKdzHdaZn8a.jpg", backdropPath: "/tt1YwEB5UVDKxCYwZEtpNUaDJIi.jpg", genreIds: [18, 10752], voteAverage: 8.0, originalLanguage: "it", depicts: "1943–44 · Rome", note: "Shot in Rome within months of the German withdrawal: a priest and a resistance leader against the Gestapo. Italian neorealism begins here." },
        { movieId: 8429, title: "Paisan", year: 1946, releaseDate: "1946-12-10", posterPath: "/r5IGAFASCXmp8m51vUbER3WwVcB.jpg", backdropPath: "/zNjp6eolIcpGx11tDbE5eekeHEG.jpg", genreIds: [18, 10752], voteAverage: 7.5, originalLanguage: "it", depicts: "1943–44 · Italy", note: "Six stories follow the Allied advance up Italy, from the landings in Sicily to the partisans of the Po delta." },
        { movieId: 1786, title: "Au Revoir les Enfants", year: 1987, releaseDate: "1987-10-07", posterPath: "/lXP90Vx7OcviBfbbokcaG6zVnPG.jpg", backdropPath: "/xaRQqHgXMZCyqLFGZ7E3oDZx0ki.jpg", genreIds: [18, 10752], voteAverage: 7.5, originalLanguage: "fr", depicts: "January 1944 · France", note: "Louis Malle’s memory of a Jewish boy hidden at his Catholic boarding school, and of the morning the Gestapo came." },
        { movieId: 1417, title: "Pan's Labyrinth", year: 2006, releaseDate: "2006-10-11", posterPath: "/khBQ6nN5FLfg9XgPXIZDkABJjqo.jpg", backdropPath: "/6G6nqSW9S7EHA9HrYl0Z8uo2H7f.jpg", genreIds: [14, 18, 10752], voteAverage: 7.8, originalLanguage: "es", depicts: "1944 · Spain", note: "In Franco’s Spain a fascist captain hunts the last guerrillas in the hills while his stepdaughter escapes into a dark fairy tale." },
        { movieId: 55368, title: "Lacombe, Lucien", year: 1974, releaseDate: "1974-01-30", posterPath: "/gHlorDyJrigxzcuZaQ5p4mseAPC.jpg", backdropPath: "/ikO0koqdi0V7Z9CJXwwKf5tiTrs.jpg", genreIds: [18, 10752], voteAverage: 7.0, originalLanguage: "fr", depicts: "June 1944 · France", note: "A farm boy turned away by the Resistance joins the collaborationist police instead: Louis Malle on collaboration as an accident of boredom and vanity." },
        { movieId: 29933, title: "Kanal", year: 1957, releaseDate: "1957-04-20", posterPath: "/mUxZNNmvX3MwIJ9LTcuw76ZdtN6.jpg", backdropPath: "/kfuJtNiY3aevZHzSMA007pbVWqH.jpg", genreIds: [10752, 18], voteAverage: 7.7, originalLanguage: "pl", depicts: "September 1944 · Warsaw", note: "The last days of the Warsaw Uprising, as a company of fighters retreats into the sewers under the city." },
        { movieId: 336050, title: "Son of Saul", year: 2015, releaseDate: "2015-06-11", posterPath: "/9ZcX6NjCJam5uwkooXffhHI29Lj.jpg", backdropPath: "/vM7FGdOnzSHYNdlJYxlzKamSPa.jpg", genreIds: [10752, 18, 53], voteAverage: 7.1, originalLanguage: "hu", depicts: "October 1944 · Auschwitz-Birkenau", note: "A prisoner forced to work in the crematoria tries to give a boy a proper burial. Filmed in tight close-up, it never lets you look away." },
        { movieId: 9075, title: "Black Book", year: 2006, releaseDate: "2006-09-14", posterPath: "/vZaYDWa3IqTNKsHCsUr72J4zTJ6.jpg", backdropPath: "/vT39NcxIWHL5XVNQGRMbS8NxXs0.jpg", genreIds: [18, 53, 10752], voteAverage: 7.5, originalLanguage: "nl", depicts: "1944–45 · Netherlands", note: "A Jewish singer goes undercover with the Gestapo for the Dutch resistance. Paul Verhoeven’s thriller is just as hard on what liberation brought." },
      ],
    },
    {
      id: "liberation-and-ruin",
      title: "Liberation and Ruin",
      period: "1944–1945",
      note: "From the Normandy beaches to the bunker in Berlin. Europe is liberated city by city, and Germany sends old men and schoolboys to fight to the end.",
      films: [
        { movieId: 857, title: "Saving Private Ryan", year: 1998, releaseDate: "1998-07-24", posterPath: "/uqx37cS8cpHg8U35f9U5IBlrCV3.jpg", backdropPath: "/rW2xRFlJRbTnBJlQTSjQmjevIwb.jpg", genreIds: [10752, 18, 36], voteAverage: 8.2, originalLanguage: "en", depicts: "June 1944 · Normandy", note: "The Omaha Beach landing, then one squad’s mission to find a single soldier whose brothers have all been killed." },
        { movieId: 515001, title: "Jojo Rabbit", year: 2019, releaseDate: "2019-10-18", posterPath: "/1mqL7VG4Ix8wmxwypmCA1HTHBky.jpg", backdropPath: "/lTyikzfGgRX5ZqIfVeT26APYfRL.jpg", genreIds: [35, 10752, 18], voteAverage: 8.0, originalLanguage: "en", depicts: "1944–45 · Germany", note: "A ten-year-old in the Hitler Youth, whose imaginary friend is Hitler, discovers that his mother is hiding a Jewish girl in the attic." },
        { movieId: 1566, title: "The Bridge", year: 1959, releaseDate: "1959-10-21", posterPath: "/jCg5NqSdUFB1S6iJu3jyXwHOE8d.jpg", backdropPath: "/lcWezs3dPkI35SzhVM6KgNRpCXV.jpg", genreIds: [18, 36, 10752], voteAverage: 7.6, originalLanguage: "de", depicts: "April 1945 · Germany", note: "Seven schoolboys drafted in the last days of the war are left to defend a worthless bridge in their home town." },
        { movieId: 613, title: "Downfall", year: 2004, releaseDate: "2004-09-16", posterPath: "/cP1ElGjBhbZAAqmueXjHDKlSwiP.jpg", backdropPath: "/xgAEfHByamMdRCA31oERQrsiutF.jpg", genreIds: [18, 36, 10752], voteAverage: 7.9, originalLanguage: "de", depicts: "April 1945 · Berlin", note: "Hitler’s last days in the bunker, seen largely through the eyes of his young secretary, Traudl Junge." },
        { movieId: 5055, title: "Ashes and Diamonds", year: 1958, releaseDate: "1958-10-03", posterPath: "/nE8aqRvVnRQEqskiarnFhdJdk8g.jpg", backdropPath: "/1QlZ3Kge4bCH01V3VibxckeVIiu.jpg", genreIds: [18, 10752, 10749], voteAverage: 7.4, originalLanguage: "pl", depicts: "May 1945 · Poland", note: "On the day the war in Europe ends, a young Home Army fighter is ordered to assassinate a Communist official. Andrzej Wajda’s masterpiece." },
      ],
    },
    {
      id: "the-pacific-ends",
      title: "The War in the Pacific Ends",
      period: "1945",
      note: "Iwo Jima and the Philippines, Japan’s cities burned from the air, Hiroshima and Nagasaki, and the surrender announced by the Emperor on the radio.",
      films: [
        { movieId: 1251, title: "Letters from Iwo Jima", year: 2006, releaseDate: "2006-12-09", posterPath: "/kZokxQtzMPURvijWYFuvh1fAvnv.jpg", backdropPath: "/69Mdg9vH6yQx08DwK02RlqO9CPp.jpg", genreIds: [28, 18, 10752], voteAverage: 7.5, originalLanguage: "en", depicts: "February–March 1945 · Iwo Jima", note: "Clint Eastwood tells the battle from the Japanese side, through soldiers’ letters home that were never sent." },
        { movieId: 31427, title: "Fires on the Plain", year: 1959, releaseDate: "1959-11-03", posterPath: "/zSCyy8GcJ1UCNGA8G5osYbZB7OD.jpg", backdropPath: "/6iAYMEk83D4XCFZ7ZF9NtCY7kDa.jpg", genreIds: [18, 10752], voteAverage: 7.6, originalLanguage: "ja", depicts: "1945 · the Philippines", note: "A sick, starving Japanese private wanders Leyte as the army disintegrates around him. Kon Ichikawa’s anti-war film is bleak to the bone." },
        { movieId: 12477, title: "Grave of the Fireflies", year: 1988, releaseDate: "1988-04-16", posterPath: "/k9tv1rXZbOhH7eiCk378x61kNQ1.jpg", backdropPath: "/aHaqZpOL7UyVu0nKqp3SMz0o2E1.jpg", genreIds: [16, 18, 10752], voteAverage: 8.5, originalLanguage: "ja", depicts: "1945 · Kobe", note: "A teenage boy and his little sister try to survive on their own after the firebombing of Kobe. Animation as devastating as any war film." },
        { movieId: 378108, title: "In This Corner of the World", year: 2016, releaseDate: "2016-11-12", posterPath: "/9Z4H4M2F8OQTB04YC1Opds8MFBb.jpg", backdropPath: "/bh5jnK2SeUw7iTbg9QHIi24S01Q.jpg", genreIds: [16, 18, 10752, 36], voteAverage: 7.9, originalLanguage: "ja", depicts: "1933–46 · Hiroshima and Kure", note: "A young woman marries into a family in Kure, Japan’s great naval port near Hiroshima, and keeps everyday life going under the air raids." },
        { movieId: 872585, title: "Oppenheimer", year: 2023, releaseDate: "2023-07-19", posterPath: "/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg", backdropPath: "/neeNHeXjMF5fXoCJRsOmkNGC7q.jpg", genreIds: [18, 36, 10752], voteAverage: 8.0, originalLanguage: "en", depicts: "1942–45 · Los Alamos", note: "The Manhattan Project, the Trinity test and the physicist who led them, haunted by what came after." },
        { movieId: 185987, title: "Black Rain", year: 1989, releaseDate: "1989-05-13", posterPath: "/uHL1uJoXZeU2zG0MMcXhfgw00tB.jpg", backdropPath: "/zX4dTyfvFoyo7dTgQa9i6s3TY3r.jpg", genreIds: [18, 36], voteAverage: 7.6, originalLanguage: "ja", depicts: "1945–50 · Hiroshima", note: "Shohei Imamura follows a young woman caught in the radioactive rain after the bomb, and the slow cruelty of the years that followed." },
        { movieId: 47370, title: "Japan's Longest Day", year: 1967, releaseDate: "1967-08-03", posterPath: "/1IfCvCMoE14B2DbLtcWz4bgkl7P.jpg", backdropPath: "/fcwsUTdFFDOMtede2O7L4qRs21U.jpg", genreIds: [18, 36, 10752], voteAverage: 7.3, originalLanguage: "ja", depicts: "August 1945 · Tokyo", note: "The 24 hours between Japan’s decision to surrender and the Emperor’s radio broadcast, including the officers’ coup that tried to stop it." },
        { movieId: 25838, title: "Devils on the Doorstep", year: 2001, releaseDate: "2001-10-26", posterPath: "/zpbyUenBJGhyA6RKa5RcQWGKOYb.jpg", backdropPath: "/epM1QllyysdMLI1G6BLP3Se80jC.jpg", genreIds: [18, 10752], voteAverage: 8.2, originalLanguage: "zh", depicts: "1945 · northern China", note: "Villagers are forced to guard a Japanese prisoner and his interpreter in Jiang Wen’s black comedy, which turns to horror." },
      ],
    },
    {
      id: "aftermath",
      title: "Aftermath",
      period: "1945–1950s",
      note: "Homecomings, rubble and reckonings: the survivors, the perpetrators and everyone who had to start again, and the memory the war left behind.",
      films: [
        { movieId: 335578, title: "Land of Mine", year: 2015, releaseDate: "2015-12-03", posterPath: "/7TOYH2VDnYbXpBKlrkdQZUSC3Du.jpg", backdropPath: "/vkzeh2G7Gwapo4J1eqGWRph2hCs.jpg", genreIds: [10752, 18, 36], voteAverage: 7.8, originalLanguage: "da", depicts: "1945 · Denmark", note: "After the surrender, German teenage prisoners of war are made to clear the mines from Denmark’s beaches by hand." },
        { movieId: 121835, title: "Lore", year: 2012, releaseDate: "2012-09-20", posterPath: "/1yWoAyREEPDfyVnOgHUVfLVitmZ.jpg", backdropPath: "/vjvrgGvCvS6crRg5bFcyoubQnZX.jpg", genreIds: [18, 10752, 53], voteAverage: 6.7, originalLanguage: "de", depicts: "1945 · Germany", note: "When their Nazi parents are taken away, a teenage girl leads her siblings across a defeated Germany and learns what her family believed in." },
        { movieId: 932, title: "The Murderers Are Among Us", year: 1946, releaseDate: "1946-10-15", posterPath: "/7XPV2ynhmW0BmzsyyHZob0qLie6.jpg", backdropPath: "/vgitnrjL4BqXeSUi7yAhILqsDXP.jpg", genreIds: [18, 10749, 53], voteAverage: 6.8, originalLanguage: "de", depicts: "1945 · Berlin", note: "The first German film made after the war: a traumatised army surgeon in the rubble of Berlin finds his former captain thriving." },
        { movieId: 254578, title: "Phoenix", year: 2014, releaseDate: "2014-09-25", posterPath: "/rJuKu5Rpg92AkzyC5rbYbqsNPI9.jpg", backdropPath: "/jaIeuFiasQ7KeJntmyNgSHmJEia.jpg", genreIds: [18], voteAverage: 6.9, originalLanguage: "de", depicts: "1945 · Berlin", note: "A camp survivor with a reconstructed face finds her husband, who doesn’t recognise her and asks her to impersonate his wife." },
        { movieId: 887, title: "The Best Years of Our Lives", year: 1946, releaseDate: "1946-11-22", posterPath: "/gd5EoAU4MM57sW3vlWxJ0NMM8cV.jpg", backdropPath: "/n0og4mDtl08x9RLTWXt8zUKpqXQ.jpg", genreIds: [18, 10749, 10752], voteAverage: 7.7, originalLanguage: "en", depicts: "1945–46 · United States", note: "Three veterans come home to a country that has moved on without them. Harold Russell, who lost both hands in the war, won two Oscars for playing one of them." },
        { movieId: 8016, title: "Germany, Year Zero", year: 1948, releaseDate: "1948-07-11", posterPath: "/sdxegsjrrvujXvv2GLPENyDlWDI.jpg", backdropPath: "/vblx2TkQFrBrEORsEssizgEqakT.jpg", genreIds: [18], voteAverage: 7.6, originalLanguage: "it", depicts: "1947 · Berlin", note: "A 12-year-old scrapes a living in bombed-out Berlin, still listening to a Nazi teacher. The last film of Roberto Rossellini’s war trilogy." },
        { movieId: 1092, title: "The Third Man", year: 1949, releaseDate: "1949-08-31", posterPath: "/vqnFHTx1phgTAsLfxZoejSbMVHA.jpg", backdropPath: "/rLLhOCgAjuvlKmjUqVb7P1UAbUI.jpg", genreIds: [53, 9648], voteAverage: 7.9, originalLanguage: "en", depicts: "Late 1940s · Vienna", note: "In a bombed and divided Vienna, a pulp novelist looks for his friend Harry Lime and finds the black market in diluted penicillin." },
        { movieId: 821, title: "Judgment at Nuremberg", year: 1961, releaseDate: "1961-12-18", posterPath: "/b6vYatvui1EXeFYfpDX4rcbueuP.jpg", backdropPath: "/tcyL1OCnkkxotZhRaErfgOT83si.jpg", genreIds: [18, 36], voteAverage: 8.0, originalLanguage: "en", depicts: "1948 · Nuremberg", note: "An American judge tries four German judges and has to decide how far a whole society’s guilt reaches." },
        { movieId: 661, title: "The Marriage of Maria Braun", year: 1979, releaseDate: "1979-03-23", posterPath: "/tXjZEzlf4WQwZ4Dt53gXeJVuO7p.jpg", backdropPath: "/ejp6CZQ64mEvewfit2fSIpOYxGR.jpg", genreIds: [18], voteAverage: 7.4, originalLanguage: "de", depicts: "1943–54 · West Germany", note: "Married for a day in 1943, a woman builds a fortune in the economic miracle while she waits for her husband. Fassbinder’s history of West Germany." },
        { movieId: 5544, title: "Hiroshima Mon Amour", year: 1959, releaseDate: "1959-06-10", posterPath: "/zieczjWnvalaxwX5EQASEx0on5f.jpg", backdropPath: "/4fynFAYPPYCkyIdt0bsCwWn3Hxv.jpg", genreIds: [18, 36, 10749], voteAverage: 7.7, originalLanguage: "fr", depicts: "1950s · Hiroshima", note: "A French actress and a Japanese architect, lovers for one night in Hiroshima, try to talk about memory, the bomb and her own wartime past." },
        { movieId: 803, title: "Night and Fog", year: 1956, releaseDate: "1956-05-22", posterPath: "/2iWYQia8enOai7QEO3TvenleD7r.jpg", backdropPath: "/cnl95VtUon66J1PLRPpsgYgwHF7.jpg", genreIds: [99, 36], voteAverage: 8.3, originalLanguage: "fr", depicts: "1955 · the camps, ten years on", note: "Alain Resnais returns to the empty camps, cutting colour footage of the ruins with archive film. Thirty-two minutes that end the history with a warning." },
      ],
    },
  ],
};

const COMING_OF_AGE: StarterList = {
  slug: "coming-of-age-canon",
  title: "The Coming-of-Age Canon",
  kicker: "Growing up on film",
  dek: "Seventy years of first loves, bad decisions, best friends and summers that end. The essential films about growing up, in the order they were made, from the invention of the screen teenager in the 1950s to now.",
  curator: "",
  coverMovieId: 235,
  sections: [
    {
      id: "first-rebellions",
      title: "First Rebellions",
      period: "1955–1970",
      note: "The teenager arrives on screen: rebels, runaways and the first films to take young people’s inner lives seriously.",
      films: [
        { movieId: 221, title: "Rebel Without a Cause", year: 1955, releaseDate: "1955-10-27", posterPath: "/yHStsC8rRRfIjqRN38BQsLh6S7k.jpg", backdropPath: "/iRUBsjkPeK21nlHqH4szJCz2Ma1.jpg", genreIds: [18], voteAverage: 7.5, originalLanguage: "en", depicts: "1950s · Los Angeles", note: "James Dean as the new kid in town, shouting “You’re tearing me apart!” at parents who can’t see him. The teenage screen hero starts here." },
        { movieId: 897, title: "Aparajito", year: 1956, releaseDate: "1956-10-11", posterPath: "/qvR2Qs42WHwCEcuwhQnterU3gVY.jpg", backdropPath: "/qDEZmaaAGhEso6kvB5kk1CROPwG.jpg", genreIds: [18], voteAverage: 7.8, originalLanguage: "bn", depicts: "1920s · Benares and Calcutta", note: "The second part of Satyajit Ray’s Apu Trilogy: a village boy wins a place at school in Calcutta and grows away from the mother who gave up everything for him." },
        { movieId: 147, title: "The 400 Blows", year: 1959, releaseDate: "1959-06-03", posterPath: "/12PuU23kkDLvTd0nb8hMlE3oShB.jpg", backdropPath: "/9w0Kk8Sleb4tkCFEUcvibMzaa16.jpg", genreIds: [18], voteAverage: 8.0, originalLanguage: "fr", depicts: "1950s · Paris", note: "Antoine Doinel skips school, lies, steals and runs to the sea. François Truffaut’s first feature gave the French New Wave its heart." },
        { movieId: 37247, title: "The Graduate", year: 1967, releaseDate: "1967-12-21", posterPath: "/8XaDpF0COV1MLsDirJMnxmYc1Wp.jpg", backdropPath: "/lIY8ZTp6OJTAMfiorDGsPsJ5LT.jpg", genreIds: [18, 10749, 35], voteAverage: 7.6, originalLanguage: "en", depicts: "1960s · California", note: "A new graduate drifts through a Californian summer, an affair with Mrs Robinson and the bus ride that ends the film. Adulthood looks like plastics." },
        { movieId: 13384, title: "Kes", year: 1970, releaseDate: "1970-04-03", posterPath: "/r1FMq75irhsQBVGjXhPU4xA9SDo.jpg", backdropPath: "/eWvxOS5g67B1b46Cff9TlYuJleY.jpg", genreIds: [18], voteAverage: 7.4, originalLanguage: "en", depicts: "1960s · Yorkshire", note: "A bullied boy in a mining town trains a kestrel, the one thing in his life that is his own. Ken Loach’s heartbreaking second feature." },
      ],
    },
    {
      id: "small-towns-long-summers",
      title: "Small Towns, Long Summers",
      period: "1970s",
      note: "Nostalgia becomes a genre: last summers before college, the army or adulthood, and the towns young people long to escape.",
      films: [
        { movieId: 25188, title: "The Last Picture Show", year: 1971, releaseDate: "1971-10-03", posterPath: "/7NYePZc0lZrRomtmQsjOJMePTEb.jpg", backdropPath: "/fvmbYtOzQJqj0Y60UwyIB9iAaMD.jpg", genreIds: [18, 10749], voteAverage: 7.6, originalLanguage: "en", depicts: "1951 · Texas", note: "Two friends come of age in a dying Texas town as its only cinema closes for good." },
        { movieId: 838, title: "American Graffiti", year: 1973, releaseDate: "1973-08-11", posterPath: "/1tjLivPad2PX8FAzWko7FPIb8d2.jpg", backdropPath: "/xdofxnT2FADbSFOJflOTLnCoZe9.jpg", genreIds: [35, 18], voteAverage: 7.1, originalLanguage: "en", depicts: "1962 · California", note: "One night of cruising before everyone leaves for college, set to wall-to-wall rock ’n’ roll." },
        { movieId: 7857, title: "Amarcord", year: 1973, releaseDate: "1973-12-18", posterPath: "/kS7i093sQpkLTawUEdgf4HVOHSc.jpg", backdropPath: "/iFQzlUmO5QmMPcSHHDdfd522x33.jpg", genreIds: [35, 18], voteAverage: 7.9, originalLanguage: "it", depicts: "1930s · Rimini", note: "Federico Fellini remembers his adolescence in a seaside town under Mussolini: half fable, half confession, entirely his own." },
        { movieId: 4495, title: "The Spirit of the Beehive", year: 1973, releaseDate: "1973-10-08", posterPath: "/o6pUTkoCh4r6EA2dHNFKA40OmH2.jpg", backdropPath: "/4vbL72K9uVaMLhnvmdg1So7kqex.jpg", genreIds: [18, 14], voteAverage: 7.6, originalLanguage: "es", depicts: "1940 · Castile", note: "After a village screening of Frankenstein, a small girl goes looking for the monster’s spirit in the empty fields." },
        { movieId: 20283, title: "Breaking Away", year: 1979, releaseDate: "1979-05-24", posterPath: "/k7b5GsVJK1hfdwoYqcczN9pBba6.jpg", backdropPath: "/yNjrT8bsr5WR9bmRjLsIwIoZtFR.jpg", genreIds: [18, 35], voteAverage: 7.2, originalLanguage: "en", depicts: "1970s · Indiana", note: "Four working-class friends in a college town, one of whom is convinced he’s an Italian cycling champion." },
      ],
    },
    {
      id: "the-teen-movie-grows-up",
      title: "The Teen Movie Grows Up",
      period: "1980s",
      note: "Hollywood finds the teenage audience, and film-makers everywhere answer with stories about the end of childhood.",
      films: [
        { movieId: 2108, title: "The Breakfast Club", year: 1985, releaseDate: "1985-02-15", posterPath: "/gp4zlj7wgbiofLMNsTPndMuO3PN.jpg", backdropPath: "/s5HDOmFZaPVQFjk9BxxDrLu1T0g.jpg", genreIds: [35, 18], voteAverage: 7.7, originalLanguage: "en", depicts: "1980s · Illinois", note: "Five strangers, one Saturday detention. John Hughes took teenagers’ feelings as seriously as they did." },
        { movieId: 8816, title: "My Life as a Dog", year: 1985, releaseDate: "1985-12-12", posterPath: "/eVg9IsX2HtR1BNYH0UAhF4JPHi7.jpg", backdropPath: "/zKqzUT0ZAljEYPLceye6ZT4H9By.jpg", genreIds: [18, 35], voteAverage: 7.3, originalLanguage: "sv", depicts: "1950s · Sweden", note: "Sent to live with relatives in a glassworks village, a 12-year-old consoles himself that at least he’s luckier than Laika, the dog sent into space." },
        { movieId: 235, title: "Stand by Me", year: 1986, releaseDate: "1986-08-08", posterPath: "/vz0w9BSehcqjDcJOjRaCk7fgJe7.jpg", backdropPath: "/yjGllQUm28R4X9xD9T5xMszirgw.jpg", genreIds: [18, 12], voteAverage: 7.8, originalLanguage: "en", depicts: "1959 · Oregon", note: "Four boys walk the railroad tracks to see a dead body, the last summer before they grow apart." },
        { movieId: 11216, title: "Cinema Paradiso", year: 1988, releaseDate: "1988-11-17", posterPath: "/aRgPnx4aPS96f7CnhJH7IG5dN1A.jpg", backdropPath: "/zoVeIgKzGJzpdG6Gwnr7iOYfIMU.jpg", genreIds: [18, 10749], voteAverage: 8.4, originalLanguage: "it", depicts: "1940s–50s · Sicily", note: "A boy grows up in the projection booth of his village cinema and never quite leaves it." },
        { movieId: 16859, title: "Kiki's Delivery Service", year: 1989, releaseDate: "1989-07-29", posterPath: "/Aufa4YdZIv4AXpR9rznwVA5SEfd.jpg", backdropPath: "/ooGaNXI2OYszAajCFdIXLr73E1S.jpg", genreIds: [16, 10751, 14], voteAverage: 7.8, originalLanguage: "ja", depicts: "A seaside city", note: "A 13-year-old witch leaves home to make her own way, and loses her magic when she loses her confidence. Hayao Miyazaki’s gentlest film." },
      ],
    },
    {
      id: "losing-innocence",
      title: "Losing Innocence",
      period: "1990s",
      note: "Growing up gets harder and more specific: dangerous streets, political violence, small-town boredom and a first love that can’t be spoken.",
      films: [
        { movieId: 650, title: "Boyz n the Hood", year: 1991, releaseDate: "1991-07-12", posterPath: "/kaS8BkTZESnkoB5i1zRQ02FIRGk.jpg", backdropPath: "/ojzo9tMl8ZLrQgdGApZJFLuS331.jpg", genreIds: [18, 80], voteAverage: 7.6, originalLanguage: "en", depicts: "1980s–90s · South Central Los Angeles", note: "Growing up in a neighbourhood where every choice can be fatal. John Singleton, 24, became the youngest person nominated for the Best Director Oscar." },
        { movieId: 15804, title: "A Brighter Summer Day", year: 1991, releaseDate: "1991-07-27", posterPath: "/3l8fOAwiN3N5n3hHnZ51eog7Zu2.jpg", backdropPath: "/hypv7bDxzqdhJfEpjRKf1aQbdc.jpg", genreIds: [80, 18, 10749], voteAverage: 8.2, originalLanguage: "zh", depicts: "1960–61 · Taipei", note: "Edward Yang’s four-hour epic of teenage gangs, first love and a real-life murder in early-1960s Taiwan." },
        { movieId: 9571, title: "Dazed and Confused", year: 1993, releaseDate: "1993-09-24", posterPath: "/msG9awbLhVZwv1Eh9Ge7SofMexW.jpg", backdropPath: "/iNNm00fWqHnlEI1O0KCTivzcPEw.jpg", genreIds: [35, 18], voteAverage: 7.3, originalLanguage: "en", depicts: "1976 · Texas", note: "The last day of school, with Richard Linklater’s sprawling cast of freshmen, seniors and stoners." },
        { movieId: 11634, title: "Show Me Love", year: 1998, releaseDate: "1998-10-23", posterPath: "/ek5fMfwGVTyQ0N0VXBT1VWqan3U.jpg", backdropPath: "/7TjeFeYpwMqI9Q2o69IcZrQoUK.jpg", genreIds: [35, 10749, 18], voteAverage: 7.1, originalLanguage: "sv", depicts: "1990s · Åmål, Sweden", note: "Two girls in a small town nobody can wait to leave, and a first love that terrifies them both." },
        { movieId: 11545, title: "Rushmore", year: 1998, releaseDate: "1998-12-11", posterPath: "/hSJ6swahAuZ8wM96lHDTwQPXUvZ.jpg", backdropPath: "/m6AI69LyhJu4o7auQNTmjyMHBVT.jpg", genreIds: [35, 18], voteAverage: 7.4, originalLanguage: "en", depicts: "1990s · Houston", note: "Max Fischer is a terrible student and the most dedicated club president in Rushmore Academy’s history." },
      ],
    },
    {
      id: "a-new-century",
      title: "A New Century",
      period: "2000s",
      note: "A boy who wants to dance, girls who refuse to fit in, a road trip across Mexico and a childhood in the City of God.",
      films: [
        { movieId: 71, title: "Billy Elliot", year: 2000, releaseDate: "2000-09-28", posterPath: "/mYtqgWCJiXpDeZwjVcC3OQGD8IR.jpg", backdropPath: "/urzflyf41uySpgciGHdQzpcaMOY.jpg", genreIds: [18, 35, 10402], voteAverage: 7.6, originalLanguage: "en", depicts: "1984 · County Durham", note: "During the miners’ strike, an 11-year-old swaps his boxing gloves for ballet shoes." },
        { movieId: 1391, title: "Y Tu Mamá También", year: 2001, releaseDate: "2001-06-08", posterPath: "/aj3rqjab8jfc2fWmcS3H3c5qbur.jpg", backdropPath: "/orIxqUMEcU3DT7qCs16Si8KWjBO.jpg", genreIds: [18, 10749], voteAverage: 7.5, originalLanguage: "es", depicts: "1999 · Mexico", note: "Two teenage friends drive across Mexico with an older woman, and the country’s realities keep breaking into their summer." },
        { movieId: 1548, title: "Ghost World", year: 2001, releaseDate: "2001-07-20", posterPath: "/uwKqnUPE4dSM0kKuMW0vXpURh2T.jpg", backdropPath: "/6zIOO1NrTehQkDaNfvga4luSRQc.jpg", genreIds: [35, 18], voteAverage: 7.1, originalLanguage: "en", depicts: "2000s · an American suburb", note: "Two sardonic best friends drift apart in the summer after high school." },
        { movieId: 598, title: "City of God", year: 2002, releaseDate: "2002-08-30", posterPath: "/k7eYdWvhYQyRQoU2TB2A2Xu2TfD.jpg", backdropPath: "/uvitbjFU4JqvMwIkMWHp69bmUzG.jpg", genreIds: [18, 80], voteAverage: 8.4, originalLanguage: "pt", depicts: "1960s–80s · Rio de Janeiro", note: "Boys grow up in a favela as the drug trade turns it into a war zone; one of them finds a way out through a camera." },
        { movieId: 2011, title: "Persepolis", year: 2007, releaseDate: "2007-06-27", posterPath: "/aU8i2QAdTyRR1nYb36Gq51xXP8p.jpg", backdropPath: "/4pfb85bv0rKkmslTp2hzAqA7RT4.jpg", genreIds: [16, 18], voteAverage: 7.9, originalLanguage: "fr", depicts: "1978–94 · Tehran and Vienna", note: "Marjane Satrapi’s animated memoir of growing up through the Iranian revolution, exile in Vienna and coming home." },
        { movieId: 24469, title: "Fish Tank", year: 2009, releaseDate: "2009-09-11", posterPath: "/rI3MKBDsWzQHi9PWDAMKkgmYcff.jpg", backdropPath: "/4VgiVdd2I3AktHkOpCeSjtP4t8b.jpg", genreIds: [18], voteAverage: 6.9, originalLanguage: "en", depicts: "2000s · Essex", note: "A volatile 15-year-old on an Essex estate dances alone and falls for her mother’s new boyfriend." },
      ],
    },
    {
      id: "now",
      title: "Now",
      period: "2010s–2020s",
      note: "The genre opens up: queer, immigrant and working-class stories, a film shot over twelve years and the memory of one holiday with a father.",
      films: [
        { movieId: 85350, title: "Boyhood", year: 2014, releaseDate: "2014-06-05", posterPath: "/2BvtvDUyxiMJ4dmKfiQf4qdOHQN.jpg", backdropPath: "/qRwkMMZhQRKM4uDaXpd2XbZZmkE.jpg", genreIds: [18], voteAverage: 7.5, originalLanguage: "en", depicts: "2002–13 · Texas", note: "Filmed a few days a year for twelve years: we watch Mason grow from six to eighteen." },
        { movieId: 266082, title: "Girlhood", year: 2014, releaseDate: "2014-10-22", posterPath: "/qZ52DlSVguX0WHYoiOD464IIONd.jpg", backdropPath: "/yJ9HQ4OrFouSj8kRF9opf8s7yGE.jpg", genreIds: [18], voteAverage: 6.5, originalLanguage: "fr", depicts: "2010s · Paris suburbs", note: "A shy teenager in the banlieue finds herself in a gang of girls, and in a new name." },
        { movieId: 336804, title: "Mustang", year: 2015, releaseDate: "2015-06-17", posterPath: "/8lrsjdydRxhKlKiGuMbbzuFKrdN.jpg", backdropPath: "/e26lUsaE9Ni7MmdhaVHVNbuzVyo.jpg", genreIds: [18], voteAverage: 7.7, originalLanguage: "fr", depicts: "2010s · Turkey", note: "Five orphaned sisters in a village by the Black Sea are locked up and married off one by one, and plan their escape." },
        { movieId: 376867, title: "Moonlight", year: 2016, releaseDate: "2016-10-21", posterPath: "/qLnfEmPrDjJfPyyddLJPkXmshkp.jpg", backdropPath: "/jm1oD3eB08LImSwL1LrzF9AJQ5b.jpg", genreIds: [18], voteAverage: 7.3, originalLanguage: "en", depicts: "1980s–2000s · Miami", note: "Chiron in three chapters, from childhood to adulthood, learning who he is and who he is allowed to love." },
        { movieId: 391713, title: "Lady Bird", year: 2017, releaseDate: "2017-09-01", posterPath: "/gl66K7zRdtNYGrxyS2YDUP5ASZd.jpg", backdropPath: "/gDcu0DkF7atjWbJtfpw43yZrNoq.jpg", genreIds: [18, 35], voteAverage: 7.2, originalLanguage: "en", depicts: "2002 · Sacramento", note: "Senior year, and a mother and daughter who love each other and can’t stop fighting." },
        { movieId: 398818, title: "Call Me by Your Name", year: 2017, releaseDate: "2017-10-01", posterPath: "/gXiE0WveDnT0n5J4sW9TMxXF4oT.jpg", backdropPath: "/4Xh2a1WeTp6b8Ksvug0pAMbX3dT.jpg", genreIds: [10749, 18], voteAverage: 8.1, originalLanguage: "en", depicts: "1983 · northern Italy", note: "One summer, a 17-year-old falls for the graduate student staying with his family." },
        { movieId: 489925, title: "Eighth Grade", year: 2018, releaseDate: "2018-01-19", posterPath: "/xTa9cLhGHfQ7084UvoPQ2bBXKqd.jpg", backdropPath: "/nDfZN2q1IPGaLiwAgr9sU209MU5.jpg", genreIds: [35, 18], voteAverage: 7.1, originalLanguage: "en", depicts: "2010s · suburban America", note: "The last week of middle school, lived on YouTube and Instagram. Bo Burnham’s first film is painfully, lovingly accurate." },
        { movieId: 965150, title: "Aftersun", year: 2022, releaseDate: "2022-10-21", posterPath: "/evKz85EKouVbIr51zy5fOtpNRPg.jpg", backdropPath: "/4jdduww9j5RyzO4ITRcuBFhqNN1.jpg", genreIds: [18], voteAverage: 7.7, originalLanguage: "en", depicts: "1990s · Turkey", note: "A woman revisits the holiday she took with her father when she was eleven, and finally sees him." },
      ],
    },
  ],
};

/** Offered in this order; the shelf order follows it. */
export const STARTER_LISTS: StarterList[] = [WORLD_WAR_II, COMING_OF_AGE];

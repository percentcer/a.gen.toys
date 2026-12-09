// Semantic emoji engine: maps real OSM/MVT/Overpass/Weather/Atlas signals to emojis,
// computes semantic feature vectors, and synthesizes "average emojis" when collapsing cells.

import { getRegionAt, getOceanBasinAt, getNearestLandmark } from './atlas.js';

// Deterministic fast 32-bit hash for stable spatial variation per cell
export function hash3(a, b, c) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

export function pick(arr, h) {
  if (!arr || !arr.length) return '🌍';
  return arr[Math.floor(h * arr.length) % arr.length];
}

// Human-readable names for our emoji vocabulary (used in Inspector)
export const EMOJI_NAMES = {
  '🌍': 'Earth (Europe & Africa)', '🌎': 'Earth (Americas)', '🌏': 'Earth (Asia & Oceania)',
  '🌊': 'Ocean & Waters', '🧊': 'Glacier & Sea Ice', '❄️': 'Snow & Frost',
  '🏔️': 'Alpine Peaks', '⛰️': 'Mountains', '🌋': 'Volcano', '🗻': 'Mount Fuji',
  '🏜️': 'Arid Desert', '🌵': 'Desert Flora', '🏝️': 'Tropical Island', '🏖️': 'Beach & Coast',
  '🌴': 'Tropical Palms', '🌳': 'Deciduous Forest', '🌲': 'Evergreen Forest', '🎋': 'Bamboo Grove',
  '🌸': 'Cherry Blossoms', '🌺': 'Tropical Blooms', '🪷': 'Lotus Wetlands', '🌻': 'Sunflowers & Meadows',
  '🌿': 'Lush Greenery', '🍁': 'Autumn Maples', '🌾': 'Farmland & Grain', '🌽': 'Cornfields',
  '🍇': 'Vineyards', '🫒': 'Olive Groves', '🍋': 'Citrus Orchards', '🍊': 'Orange Groves',
  '🍎': 'Orchards', '🥝': 'Kiwifruit Orchards', '🥭': 'Mango Groves', '🍌': 'Tropical Plantations',
  '🥥': 'Coconut Palms', '🍍': 'Tropical Fruit', '🥔': 'Highland Crops', '🍄': 'Woodland Fungi',
  '🫐': 'Nordic Berries', '☘️': 'Emerald Meadows', '🪨': 'Rocky Terrain', '🌹': 'Gardens',
  '🦁': 'Lions', '🦒': 'Giraffes', '🐘': 'Elephants', '🦓': 'Zebras', '🦏': 'Rhinos',
  '🦛': 'Hippos', '🐆': 'Leopards', '🐅': 'Tigers', '🐯': 'Tigers', '🐼': 'Giant Pandas',
  '🦘': 'Kangaroos', '🐨': 'Koalas', '🦙': 'Llamas & Alpacas', '🐪': 'Camels', '🐫': 'Bactrian Camels',
  '🐻': 'Bears', '🐻‍❄️': 'Polar Bears', '🐧': 'Penguins', '🦭': 'Seals', '🐋': 'Whales',
  '🐬': 'Dolphins', '🦈': 'Sharks', '🐠': 'Reef Fish', '🪸': 'Coral Reefs', '🐢': 'Sea Turtles',
  '🐙': 'Octopus', '🦑': 'Deep Sea Squid', '🪼': 'Jellyfish', '🦀': 'Crabs', '🦞': 'Lobsters',
  '🐟': 'Marine Fish', '🦅': 'Eagles', '🦜': 'Macaws & Parrots', '🦩': 'Flamingos', '🦚': 'Peacocks',
  '🦢': 'Swans', '🦆': 'Waterfowl', '🦥': 'Sloths', '🐒': 'Monkeys', '🦍': 'Gorillas', '🦧': 'Orangutans',
  '🦌': 'Deer & Elk', '🦊': 'Foxes', '🐺': 'Wolves', '🦬': 'Bison', '🦫': 'Beavers', '🐗': 'Wild Boar',
  '🐊': 'Crocodiles', '🦎': 'Lizards', '🐍': 'Serpents', '🐸': 'Rainforest Frogs', '🦋': 'Butterflies',
  '🦂': 'Desert Scorpions', '🐑': 'Pastoral Sheep', '🐄': 'Cattle & Dairy', '🐎': 'Horses', '🐐': 'Mountain Goats',
  '🐂': 'Bulls', '🐃': 'Water Buffalo', '🦡': 'Badgers', '🦝': 'Raccoons', '🐈': 'City Cats',
  '🍣': 'Sushi', '🍜': 'Noodles & Ramen', '🍙': 'Onigiri', '🍱': 'Bento & Cuisine', '🍡': 'Sweets & Dango',
  '🍵': 'Matcha & Tea', '🍶': 'Sake', '🥟': 'Dumplings', '🍚': 'Rice Dishes', '🍲': 'Hot Pot & Stew',
  '🧋': 'Bubble Tea', '🥡': 'Street Food', '🥢': 'East Asian Dining', '🍢': 'Skewers & Street Food',
  '🍕': 'Pizza', '🍝': 'Pasta', '🍷': 'Wine & Vineyards', '🧀': 'Artisan Cheese', '🍨': 'Gelato & Ice Cream',
  '☕': 'Coffee & Cafes', '🥐': 'Bakery & Croissants', '🥖': 'Artisan Bread', '🧁': 'Patisserie',
  '🦪': 'Oysters & Shellfish', '🥘': 'Paella & Stews', '🍤': 'Seafood', '🫖': 'Tea Culture',
  '🍺': 'Pubs & Breweries', '🍻': 'Beer Gardens', '🥧': 'Savory Pies', '🍟': 'Bistro & Fries',
  '🥨': 'Pretzels & Bakeries', '🌭': 'Street Sausages', '🍫': 'Chocolate', '🥗': 'Mediterranean Fare',
  '🥙': 'Kebabs & Wraps', '🧆': 'Falafel & Mezze', '🫓': 'Flatbreads', '🍯': 'Honey & Sweets',
  '🍛': 'Curry & Spices', '🌶️': 'Spice & Chili', '🍖': 'Roast & Grill', '🥩': 'Steak & Asado',
  '🧉': 'Yerba Mate', '🌮': 'Tacos', '🌯': 'Burritos', '🫔': 'Tamales', '🥑': 'Avocados',
  '🍹': 'Tropical Drinks', '🍔': 'Burgers & Diners', '🥞': 'Breakfast & Pancakes', '🍩': 'Donuts',
  '🫘': 'Beans & Coffee', '🥜': 'Peanuts & Harvest', '🍽️': 'Dining & Restaurants',
  '⛩️': 'Shinto Shrine', '🏯': 'Historic Castle', '🏮': 'Lantern District', '🎎': 'Cultural Heritage',
  '🥋': 'Martial Arts', '🪭': 'Traditional Arts', '🗼': 'Iconic Tower', '🗽': 'Monument & Liberty',
  '🌉': 'Iconic Bridge', '🏛️': 'Classical Landmark / Museum', '🏰': 'Castle & Fortress',
  '⛪': 'Church & Cathedral', '🕌': 'Mosque', '🕋': 'Sacred Sanctuary', '🛕': 'Temple', '🕍': 'Synagogue',
  '☸️': 'Buddhist Heritage', '🎭': 'Theatre & Performing Arts', '🎬': 'Cinema & Film', '🎨': 'Art & Galleries',
  '🎻': 'Classical Music', '🎸': 'Live Music', '🎷': 'Jazz & Blues', '🎺': 'Brass & Mariachi',
  '🪘': 'Drums & Percussion', '🥁': 'Rhythm & Carnival', '💃': 'Dance & Festivities', '🕺': 'Nightlife & Dance',
  '🎤': 'Music & Pop Culture', '🪁': 'Festivals', '🪅': 'Fiesta & Celebrations', '🪔': 'Festival of Lights',
  '🏺': 'Ancient Archaeology', '🧿': 'Mediterranean Craft', '🗿': 'Monoliths', '🎡': 'Landmark Wheel',
  '🎢': 'Theme Park', '🎰': 'Entertainment Strip', '🚀': 'Aerospace', '💻': 'Tech Hub', '🔬': 'Research Station',
  '⚽': 'Football / Soccer', '🏈': 'American Football', '⚾': 'Baseball', '🏀': 'Basketball',
  '🏏': 'Cricket', '🏉': 'Rugby', '🏒': 'Ice Hockey', '⛳': 'Golf Course', '⛷️': 'Skiing & Snowsports',
  '🏄': 'Surfing', '🤿': 'Diving & Snorkeling', '🧗': 'Climbing', '🚣': 'Rowing & Paddling',
  '🛶': 'Canoes & Canals', '⛵': 'Sailing & Harbors', '⛴️': 'Ferry & Port', '🚢': 'Shipping Lanes',
  '✈️': 'Airport', '🚄': 'High-Speed Rail', '🚂': 'Railways', '🚉': 'Transit Station', '🚲': 'Cycling Culture',
  '🛵': 'Scooters & Streets', '🏙️': 'City Skyline', '🌆': 'Urban Core', '🏘️': 'Neighborhoods',
  '🏠': 'Residential Homes', '🏭': 'Industrial District', '🏢': 'Commercial District', '🏟️': 'Stadium',
  '🏥': 'Hospital & Care', '🏫': 'Schools', '🎓': 'University Campus', '📚': 'Library',
  '🏦': 'Financial District', '🏨': 'Hotels & Hospitality', '🛒': 'Markets & Shopping', '🧺': 'Local Market',
  '⛲': 'Plaza & Fountain', '⛺': 'Camping & Trails', '🛝': 'Playground', '🪦': 'Historic Cemetery',
  '⛽': 'Highway & Fuel', '♨️': 'Hot Springs', '🌌': 'Aurora & Starry Skies', '🧭': 'Exploration',
  '☀️': 'Clear & Sunny', '🌙': 'Clear Night', '⛅': 'Partly Cloudy', '☁️': 'Cloudy',
  '🌫️': 'Foggy', '🌦️': 'Light Showers', '🌧️': 'Rainy', '🌨️': 'Snowfall', '⛈️': 'Thunderstorm',
  '💨': 'High Winds', '☔': 'Rainy Climate', '🔥': 'Extreme Heat', '🥶': 'Bitter Cold',
};

// Overpass raw cuisine -> emoji
const CUISINE_EMOJI = {
  sushi: '🍣', japanese: '🍣', ramen: '🍜', noodle: '🍜', udon: '🍜', soba: '🍜',
  pizza: '🍕', italian: '🍝', pasta: '🍝',
  burger: '🍔', american: '🍔', diner: '🍔',
  mexican: '🌮', taco: '🌮', tacos: '🌮', tex_mex: '🌯', burrito: '🌯',
  indian: '🍛', curry: '🍛', pakistani: '🍛', nepalese: '🥟',
  chinese: '🥟', dumpling: '🥟', dim_sum: '🥟', cantonese: '🥟', sichuan: '🌶️',
  thai: '🍲', vietnamese: '🍜', pho: '🍜', asian: '🍜', korean: '🍢',
  french: '🥐', crepe: '🥞', pastry: '🧁', bakery: '🥖',
  coffee_shop: '☕', coffee: '☕', tea: '🍵', bubble_tea: '🧋',
  ice_cream: '🍨', gelato: '🍨', donut: '🍩', cake: '🧁', chocolate: '🍫',
  kebab: '🥙', turkish: '🥙', falafel: '🧆', lebanese: '🧆', middle_eastern: '🧆', greek: '🥗', mediterranean: '🫒',
  seafood: '🦞', fish: '🐟', fish_and_chips: '🐟', oyster: '🦪',
  steak_house: '🥩', steak: '🥩', barbecue: '🍖', bbq: '🍖', grill: '🍖', argentinian: '🥩', brazilian: '🥩',
  german: '🥨', bavarian: '🥨', sausage: '🌭', pretzel: '🥨',
  spanish: '🥘', tapas: '🥘', portuguese: '🍤',
  pancake: '🥞', waffle: '🥞', breakfast: '🥞', sandwich: '🥖',
  salad: '🥗', vegetarian: '🥗', vegan: '🥑',
};

// OpenMapTiles POI class/subclass + Overpass amenity/shop/tourism/leisure -> emoji
export function poiToEmoji(poi, region) {
  if (!poi) return null;
  const sub = (poi.sub || poi.subclass || '').toLowerCase();
  const cls = (poi.cls || poi.class || '').toLowerCase();
  const cuisine = (poi.cuisine || '').toLowerCase().split(';')[0].trim();
  const religion = (poi.religion || '').toLowerCase();

  if (cuisine && CUISINE_EMOJI[cuisine]) {
    return { emoji: CUISINE_EMOJI[cuisine], cat: 'food', label: poi.name || `${cuisine} spot`, source: 'osm' };
  }
  if (religion) {
    if (religion === 'christian') return { emoji: '⛪', cat: 'culture', label: poi.name || 'Church', source: 'osm' };
    if (religion === 'muslim') return { emoji: '🕌', cat: 'culture', label: poi.name || 'Mosque', source: 'osm' };
    if (religion === 'jewish') return { emoji: '🕍', cat: 'culture', label: poi.name || 'Synagogue', source: 'osm' };
    if (religion === 'hindu') return { emoji: '🛕', cat: 'culture', label: poi.name || 'Hindu Temple', source: 'osm' };
    if (religion === 'buddhist') return { emoji: '🛕', cat: 'culture', label: poi.name || 'Buddhist Temple', source: 'osm' };
    if (religion === 'shinto') return { emoji: '⛩️', cat: 'culture', label: poi.name || 'Shinto Shrine', source: 'osm' };
  }

  const key = sub || cls;
  switch (key) {
    case 'restaurant':
    case 'food_court':
      return { emoji: region ? region.food[0] : '🍽️', cat: 'food', label: poi.name || 'Restaurant', source: 'osm' };
    case 'cafe':
    case 'coffee':
      return { emoji: '☕', cat: 'food', label: poi.name || 'Cafe', source: 'osm' };
    case 'fast_food':
      return { emoji: '🍔', cat: 'food', label: poi.name || 'Fast Food', source: 'osm' };
    case 'bar':
    case 'pub':
    case 'nightclub':
      return { emoji: '🍺', cat: 'food', label: poi.name || 'Bar / Pub', source: 'osm' };
    case 'biergarten':
    case 'brewery':
      return { emoji: '🍻', cat: 'food', label: poi.name || 'Brewery', source: 'osm' };
    case 'bakery':
    case 'pastry':
      return { emoji: '🥐', cat: 'food', label: poi.name || 'Bakery', source: 'osm' };
    case 'ice_cream':
      return { emoji: '🍨', cat: 'food', label: poi.name || 'Ice Cream', source: 'osm' };
    case 'vineyard':
    case 'winery':
      return { emoji: '🍷', cat: 'food', label: poi.name || 'Winery', source: 'osm' };
    case 'marketplace':
      return { emoji: '🧺', cat: 'food', label: poi.name || 'Market', source: 'osm' };
    case 'supermarket':
    case 'greengrocer':
    case 'grocery':
      return { emoji: '🛒', cat: 'food', label: poi.name || 'Market', source: 'osm' };
    case 'hospital':
    case 'clinic':
      return { emoji: '🏥', cat: 'urban', label: poi.name || 'Hospital', source: 'osm' };
    case 'university':
    case 'college':
      return { emoji: '🎓', cat: 'culture', label: poi.name || 'University', source: 'osm' };
    case 'school':
    case 'kindergarten':
      return { emoji: '🏫', cat: 'urban', label: poi.name || 'School', source: 'osm' };
    case 'library':
      return { emoji: '📚', cat: 'culture', label: poi.name || 'Library', source: 'osm' };
    case 'museum':
      return { emoji: '🏛️', cat: 'culture', label: poi.name || 'Museum', source: 'osm' };
    case 'gallery':
    case 'artwork':
    case 'arts_centre':
      return { emoji: '🎨', cat: 'culture', label: poi.name || 'Art & Gallery', source: 'osm' };
    case 'theatre':
    case 'opera':
      return { emoji: '🎭', cat: 'culture', label: poi.name || 'Theatre', source: 'osm' };
    case 'cinema':
      return { emoji: '🎬', cat: 'culture', label: poi.name || 'Cinema', source: 'osm' };
    case 'stadium':
      return { emoji: '🏟️', cat: 'culture', label: poi.name || 'Stadium', source: 'osm' };
    case 'pitch':
    case 'sports_centre':
      return { emoji: '⚽', cat: 'culture', label: poi.name || 'Sports', source: 'osm' };
    case 'golf_course':
      return { emoji: '⛳', cat: 'culture', label: poi.name || 'Golf Course', source: 'osm' };
    case 'swimming_pool':
      return { emoji: '🏊', cat: 'culture', label: poi.name || 'Pool', source: 'osm' };
    case 'place_of_worship': {
      // Regional default if religion tag wasn't present in MVT
      const rEmoji = region && region.id === 'japan' ? '⛩️'
        : region && (region.id.includes('arabia') || region.id.includes('egypt') || region.id.includes('sahara') || region.id.includes('turkey')) ? '🕌'
        : region && region.id === 'india' ? '🛕' : '⛪';
      return { emoji: rEmoji, cat: 'culture', label: poi.name || 'Place of Worship', source: 'osm' };
    }
    case 'castle':
    case 'fort':
      return { emoji: '🏰', cat: 'culture', label: poi.name || 'Castle', source: 'osm' };
    case 'monument':
    case 'memorial':
    case 'ruins':
    case 'archaeological_site':
      return { emoji: '🏛️', cat: 'culture', label: poi.name || 'Historic Site', source: 'osm' };
    case 'zoo':
      return { emoji: region ? region.animals[0] : '🦁', cat: 'animal', label: poi.name || 'Zoo', source: 'osm' };
    case 'aquarium':
      return { emoji: '🐠', cat: 'animal', label: poi.name || 'Aquarium', source: 'osm' };
    case 'theme_park':
    case 'attraction':
      return { emoji: '🎢', cat: 'culture', label: poi.name || 'Attraction', source: 'osm' };
    case 'park':
    case 'garden':
    case 'dog_park':
    case 'nature_reserve':
      return { emoji: region && region.plants ? region.plants[0] : '🌳', cat: 'plant', label: poi.name || 'Park', source: 'osm' };
    case 'playground':
      return { emoji: '🛝', cat: 'urban', label: poi.name || 'Playground', source: 'osm' };
    case 'camp_site':
    case 'caravan_site':
      return { emoji: '⛺', cat: 'biome', label: poi.name || 'Campsite', source: 'osm' };
    case 'beach':
      return { emoji: '🏖️', cat: 'biome', label: poi.name || 'Beach', source: 'osm' };
    case 'marina':
    case 'harbour':
    case 'harbor':
      return { emoji: '⛵', cat: 'water', label: poi.name || 'Marina', source: 'osm' };
    case 'ferry_terminal':
      return { emoji: '⛴️', cat: 'water', label: poi.name || 'Ferry', source: 'osm' };
    case 'station':
    case 'halt':
    case 'subway':
    case 'tram_stop':
    case 'railway':
      return { emoji: '🚉', cat: 'urban', label: poi.name || 'Station', source: 'osm' };
    case 'aerodrome':
    case 'airport':
      return { emoji: '✈️', cat: 'urban', label: poi.name || 'Airport', source: 'osm' };
    case 'hotel':
    case 'hostel':
    case 'motel':
    case 'resort':
      return { emoji: '🏨', cat: 'urban', label: poi.name || 'Hotel', source: 'osm' };
    case 'bank':
      return { emoji: '🏦', cat: 'urban', label: poi.name || 'Bank', source: 'osm' };
    case 'fountain':
      return { emoji: '⛲', cat: 'urban', label: poi.name || 'Fountain', source: 'osm' };
    case 'cemetery':
    case 'grave_yard':
      return { emoji: '🪦', cat: 'culture', label: poi.name || 'Cemetery', source: 'osm' };
    case 'bicycle':
    case 'bicycle_rental':
      return { emoji: '🚲', cat: 'culture', label: poi.name || 'Cycling', source: 'osm' };
    case 'books':
      return { emoji: '📚', cat: 'culture', label: poi.name || 'Bookshop', source: 'osm' };
    case 'florist':
      return { emoji: '🌸', cat: 'plant', label: poi.name || 'Florist', source: 'osm' };
    case 'peak':
    case 'volcano':
      return { emoji: key === 'volcano' ? '🌋' : '🏔️', cat: 'biome', label: poi.name || 'Peak', source: 'osm' };
    case 'tree':
      return { emoji: region && region.plants ? region.plants[0] : '🌳', cat: 'plant', label: poi.name || 'Tree', source: 'osm' };
    default:
      if (cls === 'food_and_drink' || cls === 'restaurant') {
        return { emoji: region ? region.food[0] : '🍽️', cat: 'food', label: poi.name || 'Dining', source: 'osm' };
      }
      if (cls === 'shop') {
        return { emoji: '🛒', cat: 'urban', label: poi.name || 'Shop', source: 'osm' };
      }
      if (cls === 'lodging') {
        return { emoji: '🏨', cat: 'urban', label: poi.name || 'Lodging', source: 'osm' };
      }
      if (cls === 'park') {
        return { emoji: '🌳', cat: 'plant', label: poi.name || 'Park', source: 'osm' };
      }
      if (cls === 'religion') {
        return { emoji: '⛪', cat: 'culture', label: poi.name || 'Sanctuary', source: 'osm' };
      }
      if (cls === 'education' || cls === 'school') {
        return { emoji: '🏫', cat: 'urban', label: poi.name || 'School', source: 'osm' };
      }
      if (cls === 'hospital') {
        return { emoji: '🏥', cat: 'urban', label: poi.name || 'Medical', source: 'osm' };
      }
      return null;
  }
}

// Convert Open-Meteo WMO weather code + temperature + wind + isDay -> emoji & label
export function weatherToEmoji(w) {
  if (!w) return null;
  const code = w.code ?? 0;
  const temp = w.tempC ?? 15;
  const wind = w.windKmh ?? 10;
  const isDay = w.isDay !== 0;

  if (code >= 95) return { emoji: '⛈️', label: 'Thunderstorm', temp };
  if (code >= 85 || (code >= 71 && code <= 77)) return { emoji: '❄️', label: 'Snow', temp };
  if (code >= 80 || (code >= 61 && code <= 67)) return { emoji: '🌧️', label: 'Rain', temp };
  if (code >= 51 && code <= 57) return { emoji: '🌦️', label: 'Drizzle', temp };
  if (code === 45 || code === 48) return { emoji: '🌫️', label: 'Fog', temp };
  if (code === 3) return { emoji: '☁️', label: 'Overcast', temp };
  if (code === 1 || code === 2) return { emoji: isDay ? '⛅' : '☁️', label: 'Partly Cloudy', temp };
  if (wind >= 50) return { emoji: '💨', label: 'Windy', temp };
  if (temp >= 37) return { emoji: '🔥', label: 'Extreme Heat', temp };
  if (temp <= -15) return { emoji: '🥶', label: 'Freezing', temp };
  return { emoji: isDay ? '☀️' : '🌙', label: isDay ? 'Clear' : 'Clear Night', temp };
}

// Compute subtle cartographic background tint for crisp continental & biome legibility
function computeTint(raw, region, isOcean, isCoast, lat) {
  if (isOcean) {
    if (Math.abs(lat) > 66 || raw.ice > 0.35) return '#18374d';
    if (region && (region.id === 'australia_reef' || region.id === 'caribbean' || region.id === 'maritime_sea' || region.id === 'pacific_islands')) {
      return '#0f3952';
    }
    return '#0d253d';
  }
  if (isCoast && raw.water > 0.42) return '#153a4f';
  if (raw.ice > 0.32 || region.biome === 'ice' || Math.abs(lat) > 72) return '#3a4b5c';
  if (raw.building > 0.14 || raw.commercial > 0.25 || raw.residential > 0.32) return '#342c3c';
  if (raw.sand > 0.28 || region.biome === 'desert' || region.biome === 'outback_desert') return '#443524';
  if (raw.park > 0.22 || raw.wood > 0.25 || region.biome === 'tropical_rainforest') return '#1c3828';
  if (raw.farmland > 0.25) return '#323a22';
  if (region.biome === 'alpine') return '#333a44';
  if (region.biome === 'savanna' || region.biome === 'savanna_steppe') return '#3c3622';
  if (region.biome === 'boreal') return '#1d322c';
  return '#243628';
}

/**
 * Core resolver: converts a cell's real OSM/MVT + Overpass + Weather + Atlas signals
 * into its chosen emoji, semantic vector, category, reason string, and backdrop tint.
 *
 * lens: 'blend' | 'nature' | 'wildlife' | 'food' | 'culture' | 'weather'
 */
export function resolveCellEmoji(raw, lat, lon, z, x, y, lens = 'blend', weather = null) {
  // Special planetary collapse at zoom 0 and zoom 1!
  if (z === 0) {
    return {
      emoji: '🌍',
      cat: 'planet',
      label: 'Planet Earth',
      reason: 'Entire world averaged into a single globe',
      bg: '#0d253d',
      region: 'Earth',
      flag: '🌍',
      isOcean: false,
      vec: [0.71, 0.18, 0.08, 0.08, 0.04, 0.15, 0.25, 0.25],
    };
  }
  if (z === 1) {
    const map1 = [
      ['🌎', 'Western Hemisphere (North)', '#18344a'],
      ['🌍', 'Eastern Hemisphere (North)', '#1b353c'],
      ['🌊', 'South Pacific & Americas', '#0f2b42'],
      ['🌏', 'Indo-Pacific & Southern', '#133144'],
    ];
    const m = map1[(y & 1) * 2 + (x & 1)];
    return {
      emoji: m[0],
      cat: 'planet',
      label: m[1],
      reason: 'Hemisphere average',
      bg: m[2],
      region: m[1],
      flag: m[0],
      isOcean: false,
      vec: [0.68, 0.2, 0.1, 0.1, 0.05, 0.15, 0.25, 0.25],
    };
  }

  const h1 = hash3(z, x, y);
  const h2 = hash3(z + 31, x * 7 + 3, y * 13 + 5);
  const h3 = hash3(z + 97, x * 19 + 11, y * 29 + 17);

  const region = getRegionAt(lat, lon);
  const basin = getOceanBasinAt(lat, lon);
  const waterFrac = raw.water ?? 0;
  const landFrac = 1 - waterFrac;
  const hasSettlement = Boolean(
    raw.building > 0.04 ||
    raw.residential > 0.08 ||
    (raw.places && raw.places.some(p => p.cls === 'city' || p.cls === 'town' || p.cls === 'island'))
  );
  const isOcean = waterFrac >= 0.74 && (!hasSettlement || waterFrac >= 0.90);
  const isCoast = waterFrac > 0.18 && waterFrac < 0.74;
  const isPolar = Math.abs(lat) > 68;

  const bg = computeTint(raw, region, isOcean, isCoast, lat);

  // Compute 8-dim semantic feature vector for hierarchical averaging:
  // [water, green, arid, cold, urban, food, culture, wildlife]
  const urbanScore = Math.min(1,
    (raw.building || 0) * 2.2 +
    (raw.commercial || 0) * 1.4 +
    (raw.residential || 0) * 1.0 +
    (raw.transit || 0) * 0.6 +
    (raw.places && raw.places.some(p => p.cls === 'city' || p.cls === 'town') ? 0.55 : 0)
  );
  const greenScore = Math.min(1, (raw.wood || 0) * 1.3 + (raw.park || 0) * 1.2 + (raw.grass || 0) * 0.7 + (raw.farmland || 0) * 0.6);
  const aridScore = Math.min(1, (raw.sand || 0) * 1.3 + (landFrac > 0.3 ? (region.climate?.arid || 0) * 0.7 : 0));
  const coldScore = Math.min(1, (raw.ice || 0) * 1.5 + (Math.abs(lat) > 60 ? (Math.abs(lat) - 58) / 25 : 0));

  const vec = [
    waterFrac,
    greenScore * landFrac,
    aridScore * landFrac,
    coldScore,
    urbanScore * landFrac,
    (raw.farmland || 0) * 0.8 + (urbanScore > 0.3 ? 0.45 : 0.15),
    (urbanScore > 0.25 ? 0.65 : 0.25),
    (1 - urbanScore * 0.7) * 0.75,
  ];

  const make = (emoji, cat, label, reason) => ({
    emoji,
    cat,
    label: label || EMOJI_NAMES[emoji] || region.name,
    reason,
    bg,
    region: isOcean ? basin.name : region.name,
    flag: isOcean ? '🌊' : region.flag,
    isOcean,
    vec,
  });

  // ---- WEATHER LENS ----
  if (lens === 'weather') {
    if (weather) {
      const w = weatherToEmoji(weather);
      return make(w.emoji, 'weather', `${w.label} · ${Math.round(w.temp)}°C`, `Live Open-Meteo weather (${Math.round(w.temp)}°C)`);
    }
    // Climate fallback while Open-Meteo batch loads
    const cl = region.climate || { tempC: 15, arid: 0.2, rain: 0.5 };
    if (isPolar || cl.tempC <= -4) return make('❄️', 'weather', `Cold Climate (~${cl.tempC}°C)`, 'Regional climate baseline (loading live weather)');
    if (cl.arid > 0.7) return make('☀️', 'weather', `Arid & Sunny (~${cl.tempC}°C)`, 'Regional climate baseline (loading live weather)');
    if (cl.rain > 0.72) return make(h1 < 0.5 ? '🌧️' : '🌦️', 'weather', `Humid / Rainy (~${cl.tempC}°C)`, 'Regional climate baseline (loading live weather)');
    return make(h1 < 0.55 ? '⛅' : '☀️', 'weather', `Temperate (~${cl.tempC}°C)`, 'Regional climate baseline (loading live weather)');
  }

  // ---- WATER / OCEAN CELLS ----
  if (isOcean) {
    const isFreshLake = raw.waterClasses && (raw.waterClasses.has('lake') || raw.waterClasses.has('pond') || raw.waterClasses.has('river'));
    if (isFreshLake && z >= 8) {
      if (lens === 'wildlife') return make(h1 < 0.5 ? '🦆' : '🐟', 'animal', 'Freshwater Wildlife', 'OSM inland lake / river');
      if (h1 < 0.16) return make('🦆', 'animal', 'Waterfowl', 'OSM inland water');
      if (h1 < 0.26) return make('⛵', 'culture', 'Lake Sailing', 'OSM inland water');
      return make('🌊', 'water', (raw.waterNames && raw.waterNames[0]?.name) || 'Lake & River', 'OSM inland water');
    }

    // Polar ice seas
    if (raw.ice > 0.25 || (Math.abs(lat) > 70 && h1 < 0.52) || (lat < -62 && h1 < 0.62)) {
      if (lens === 'wildlife') {
        return make(lat < 0 ? (h2 < 0.65 ? '🐧' : '🐋') : (h2 < 0.55 ? '🐻‍❄️' : '🦭'), 'animal', 'Polar Marine Life', basin.name);
      }
      if (h2 < 0.22) return make(lat < 0 ? '🐧' : '🐻‍❄️', 'animal', lat < 0 ? 'Antarctic Penguins' : 'Arctic Polar Bears', basin.name);
      return make('🧊', 'biome', 'Sea Ice & Glaciers', basin.name);
    }

    if (lens === 'wildlife') {
      // Show abundant marine wildlife across oceans
      const marineOnly = basin.emojis.filter(e => e !== '🌊' && e !== '⛵' && e !== '🚢' && e !== '🏝️' && e !== '🏖️');
      if (h1 < 0.42 && marineOnly.length) {
        const e = pick(marineOnly, h2);
        return make(e, 'animal', EMOJI_NAMES[e] || 'Marine Life', `Native wildlife · ${basin.name}`);
      }
      return make('🌊', 'water', basin.name, 'Open ocean');
    }

    if (lens === 'food') {
      if (h1 < 0.16) {
        const e = pick(['🐟', '🦞', '🦀', '🐙', '🍤'], h2);
        return make(e, 'food', EMOJI_NAMES[e], `Marine fisheries · ${basin.name}`);
      }
      return make('🌊', 'water', basin.name, 'Open ocean');
    }

    if (lens === 'culture') {
      if (h1 < 0.12) {
        const e = pick(['⛵', '🚢', '⛴️', '🧭'], h2);
        return make(e, 'culture', EMOJI_NAMES[e], `Maritime routes · ${basin.name}`);
      }
      return make('🌊', 'water', basin.name, 'Open ocean');
    }

    // Blend & Nature lenses over oceans: clean readable ocean with ~15% lively marine highlights
    if (h1 < 0.15) {
      const e = pick(basin.emojis, h2);
      return make(e, e === '🌊' ? 'water' : 'animal', EMOJI_NAMES[e] || basin.name, basin.name);
    }
    return make('🌊', 'water', (raw.waterNames && raw.waterNames[0]?.name) || basin.name, `OSM ocean · ${basin.name}`);
  }

  // ---- OVERPASS & OSM DEEP POIs (high priority at detailed zoom) ----
  const allPois = [];
  if (raw.overpassPois && raw.overpassPois.length) {
    for (const p of raw.overpassPois) allPois.push(p);
  }
  if (raw.pois && raw.pois.length) {
    for (const p of raw.pois) allPois.push(p);
  }

  if (allPois.length && z >= 12) {
    // Score POIs against active lens
    let bestPoi = null;
    let bestScore = -1;
    for (let i = 0; i < allPois.length; i++) {
      const mapped = poiToEmoji(allPois[i], region);
      if (!mapped) continue;
      let score = 10 - Math.min(8, (allPois[i].rank ?? 20) * 0.1);
      if (allPois[i].cuisine) score += 6;
      if (allPois[i].religion) score += 5;
      if (allPois[i].name) score += 2;
      if (lens === 'food' && mapped.cat === 'food') score += 15;
      if (lens === 'culture' && mapped.cat === 'culture') score += 15;
      if (lens === 'nature' && (mapped.cat === 'plant' || mapped.cat === 'biome')) score += 15;
      if (lens === 'wildlife' && mapped.cat === 'animal') score += 15;
      if (score > bestScore) {
        bestScore = score;
        bestPoi = mapped;
      }
    }
    const lensMatches = !bestPoi ? false : (
      lens === 'blend' ||
      (lens === 'food' && bestPoi.cat === 'food') ||
      (lens === 'culture' && bestPoi.cat === 'culture') ||
      (lens === 'nature' && (bestPoi.cat === 'plant' || bestPoi.cat === 'biome')) ||
      (lens === 'wildlife' && bestPoi.cat === 'animal')
    );
    if (bestPoi && lensMatches) {
      return make(bestPoi.emoji, bestPoi.cat, bestPoi.label, `Real OSM POI · ${bestPoi.label}`);
    }
  }

  // ---- AIRPORTS & MOUNTAIN PEAKS FROM REAL OSM ----
  if (raw.airports && raw.airports.length && (lens === 'blend' || lens === 'culture') && z >= 10) {
    const ap = raw.airports[0];
    return make('✈️', 'urban', ap.name || ap.iata || 'Airport', `OSM Airport${ap.iata ? ` (${ap.iata})` : ''}`);
  }
  if (raw.peaks && raw.peaks.length && (lens === 'blend' || lens === 'nature')) {
    const pk = raw.peaks[0];
    const isVolcano = (pk.cls === 'volcano') || /volcan|etna|vesuv|fuji|kilauea|st\. helens/i.test(pk.name || '');
    const e = /fuji/i.test(pk.name || '') ? '🗻' : isVolcano ? '🌋' : (pk.ele > 2200 || Math.abs(lat) > 45 ? '🏔️' : '⛰️');
    return make(e, 'biome', pk.name || 'Mountain Peak', `OSM Peak${pk.ele ? ` (${pk.ele}m)` : ''}`);
  }

  // ---- ICONIC LANDMARKS AT REGIONAL / CITY SCALES ----
  const cellSpanDeg = 360 / Math.pow(2, z);
  const lm = getNearestLandmark(lat, lon, Math.max(0.18, cellSpanDeg * 0.72));
  if (lm && z >= 4 && z <= 14) {
    const lmOk = lens === 'blend' ||
      (lens === 'wildlife' && lm.cat === 'animal') ||
      (lens === 'nature' && lm.cat === 'biome') ||
      (lens === 'culture' && (lm.cat === 'culture' || lm.cat === 'landmark'));
    if (lmOk) {
      return make(lm.emoji, lm.cat, lm.name, `Landmark · ${lm.name}`);
    }
  }

  // ---- SUBCLASS SPECIAL POLYGONS FROM OSM ----
  const subs = raw.subclasses;
  if (subs && subs.size > 0 && z >= 10) {
    if (subs.has('vineyard') && (lens === 'blend' || lens === 'food' || lens === 'nature')) {
      return make(lens === 'food' ? '🍷' : '🍇', 'food', 'Vineyard', 'OSM vineyard landcover');
    }
    if (subs.has('orchard') && (lens === 'blend' || lens === 'food' || lens === 'nature')) {
      const fruit = region.plants.find(e => '🍎🍊🍋🫒🥭🍌🥝'.includes(e)) || '🍎';
      return make(fruit, 'plant', 'Orchard', 'OSM orchard landcover');
    }
    if (subs.has('stadium') && (lens === 'blend' || lens === 'culture')) {
      return make('🏟️', 'culture', 'Stadium', 'OSM stadium');
    }
    if (subs.has('university') && (lens === 'blend' || lens === 'culture')) {
      return make('🎓', 'culture', 'University', 'OSM university campus');
    }
    if (subs.has('hospital') && lens === 'blend') {
      return make('🏥', 'urban', 'Hospital', 'OSM hospital');
    }
    if (subs.has('zoo') && (lens === 'blend' || lens === 'wildlife')) {
      return make(pick(region.animals, h2), 'animal', 'Zoo / Sanctuary', 'OSM zoo');
    }
    if (subs.has('beach') && (lens === 'blend' || lens === 'nature')) {
      return make('🏖️', 'biome', 'Beach', 'OSM sandy beach');
    }
    if (subs.has('cemetery') && lens === 'culture') {
      return make('🪦', 'culture', 'Cemetery', 'OSM cemetery');
    }
  }

  // ---- FOCUSED LENSES (WILDLIFE / FOOD / CULTURE / NATURE) ----
  if (lens === 'wildlife') {
    const e = pick(region.animals, h1);
    return make(e, 'animal', EMOJI_NAMES[e] || `${region.name} Wildlife`, `Native fauna · ${region.name}`);
  }
  if (lens === 'food') {
    if (raw.farmland > 0.25 && h1 < 0.45) {
      const e = pick(region.plants, h2);
      return make(e, 'plant', EMOJI_NAMES[e] || 'Agriculture', `OSM farmland · ${region.name}`);
    }
    const e = pick(region.food, h1);
    return make(e, 'food', EMOJI_NAMES[e] || `${region.name} Cuisine`, `Regional foodways · ${region.name}`);
  }
  if (lens === 'culture') {
    if (h1 < 0.34 && region.people && region.people.length) {
      const e = pick(region.people, h2);
      return make(e, 'people', `People & Life · ${region.name}`, `Regional culture & daily life · ${region.name}`);
    }
    const e = pick(region.culture, h2);
    return make(e, 'culture', EMOJI_NAMES[e] || `${region.name} Culture`, `Cultural heritage · ${region.name}`);
  }
  if (lens === 'nature') {
    return resolveNatureEmoji(raw, region, lat, isCoast, h1, h2, make);
  }

  // ---- DEFAULT "BLEND" LENS: AUTHENTIC MULTI-FACET TAPESTRY ----
  // Strongly respects real OSM physical features (cities, coastlines, forests, farms, ice, desert, parks)
  // while weaving regional culture, food, people, wildlife, plants & live weather!

  // 1. Live dramatic weather cameo (storms / heavy snow) when live weather is available
  if (weather && (weather.code >= 95 || (weather.code >= 73 && weather.code <= 77)) && h3 < 0.16) {
    const w = weatherToEmoji(weather);
    return make(w.emoji, 'weather', `Live ${w.label}`, `Live Open-Meteo · ${Math.round(w.temp)}°C`);
  }

  // 2. Named OSM Major City / Capital / Urban Core
  const majorPlace = raw.places && raw.places.find(p => p.cls === 'city' || p.capital);
  if (majorPlace || urbanScore > 0.38) {
    const placeName = majorPlace ? majorPlace.name : (raw.places && raw.places[0]?.name) || region.name;
    // Mix urban architecture, regional food, culture, and people!
    if (raw.park > 0.30) {
      const e = pick(region.plants, h2);
      return make(e, 'plant', `${placeName} Park`, `OSM urban park · ${placeName}`);
    }
    if (h1 < 0.30) {
      const e = raw.building > 0.28 || raw.commercial > 0.25 || (majorPlace && majorPlace.rank <= 4) ? '🏙️' : '🏘️';
      return make(e, 'urban', placeName, `OSM urban area · ${placeName}`);
    }
    if (h1 < 0.56) {
      const e = pick(region.food, h2);
      return make(e, 'food', `${EMOJI_NAMES[e] || 'Cuisine'} · ${placeName}`, `Regional food in ${placeName}`);
    }
    if (h1 < 0.80) {
      const e = pick(region.culture, h2);
      return make(e, 'culture', `${EMOJI_NAMES[e] || 'Culture'} · ${placeName}`, `Culture & landmarks · ${placeName}`);
    }
    const e = pick(region.people, h2);
    return make(e, 'people', `People of ${placeName}`, `Community & daily life · ${region.name}`);
  }

  // 3. Suburban / Towns / Residential OSM landuse
  if (raw.residential > 0.22 || raw.building > 0.08) {
    if (h1 < 0.42) return make('🏘️', 'urban', 'Neighborhood', `OSM residential · ${region.name}`);
    if (h1 < 0.65) return make(pick(region.food, h2), 'food', null, `Local food · ${region.name}`);
    if (h1 < 0.84) return make(pick(region.people, h2), 'people', `Community · ${region.name}`, `Local life · ${region.name}`);
    return make(pick(region.culture, h2), 'culture', null, `Local culture · ${region.name}`);
  }

  // 4. Coastlines & Islands
  if (isCoast && landFrac < 0.62) {
    if (Math.abs(lat) > 64 || raw.ice > 0.2) {
      return make(h1 < 0.6 ? '🧊' : (lat < 0 ? '🐧' : '🦭'), 'biome', 'Polar Coast', `OSM coastline · ${region.name}`);
    }
    if (Math.abs(lat) < 28) {
      const e = h1 < 0.42 ? '🏖️' : h1 < 0.72 ? '🏝️' : '🌴';
      return make(e, 'biome', EMOJI_NAMES[e], `Tropical coast · ${region.name}`);
    }
    const e = h1 < 0.45 ? '🏖️' : h1 < 0.72 ? '⛵' : pick(region.ocean, h2);
    return make(e, 'biome', EMOJI_NAMES[e] || 'Coastline', `OSM coastline · ${region.name}`);
  }

  // 5. OSM Protected Parks & Nature Reserves -> Wildlife & Flora showcase!
  if (raw.park > 0.25) {
    if (h1 < 0.52) {
      const e = pick(region.animals, h2);
      return make(e, 'animal', EMOJI_NAMES[e], `OSM park wildlife · ${region.name}`);
    }
    const e = pick(region.plants, h2);
    return make(e, 'plant', EMOJI_NAMES[e], `OSM park flora · ${region.name}`);
  }

  // 6. OSM Farmland -> Agriculture & Regional Food
  if (raw.farmland > 0.26) {
    if (h1 < 0.48) return make('🌾', 'plant', 'Farmland', `OSM farmland · ${region.name}`);
    if (h1 < 0.78) return make(pick(region.food, h2), 'food', null, `Agricultural foodways · ${region.name}`);
    return make(pick(region.plants, h2), 'plant', null, `Regional crops · ${region.name}`);
  }

  // 7. OSM Ice / Glacier / Polar regions
  if (raw.ice > 0.25 || region.biome === 'ice') {
    if (h1 < 0.24) return make(pick(region.animals, h2), 'animal', null, `Polar fauna · ${region.name}`);
    return make(h1 < 0.65 ? '🧊' : '❄️', 'biome', 'Ice Sheet & Glaciers', `OSM ice · ${region.name}`);
  }

  // 8. OSM Desert / Sand / Arid regions
  if (raw.sand > 0.25 || region.biome === 'desert' || region.biome === 'outback_desert') {
    if (h1 < 0.44) return make('🏜️', 'biome', 'Desert', `${region.name} desert`);
    if (h1 < 0.70) return make(pick(region.animals, h2), 'animal', null, `Desert wildlife · ${region.name}`);
    if (h1 < 0.86) return make(pick(region.plants, h2), 'plant', null, `Arid flora · ${region.name}`);
    return make(pick(region.culture, h2), 'culture', null, `Desert heritage · ${region.name}`);
  }

  // 9. OSM Forests & Woodlands
  if (raw.wood > 0.24) {
    if (h1 < 0.50) {
      const tree = region.biome === 'tropical_rainforest' ? '🌴'
        : region.biome === 'boreal' || region.biome === 'alpine' ? '🌲'
        : pick(region.plants, h2);
      return make(tree, 'plant', EMOJI_NAMES[tree], `OSM forest · ${region.name}`);
    }
    if (h1 < 0.80) return make(pick(region.animals, h2), 'animal', null, `Forest wildlife · ${region.name}`);
    return make(pick(region.plants, h2), 'plant', null, `Native flora · ${region.name}`);
  }

  // 10. General Regional Land (Macro scale or rural OSM land):
  // Rich balanced mix of biome/plants (36%), wildlife (24%), culture (18%), food (14%), people (8%)
  if (h1 < 0.36) {
    return resolveNatureEmoji(raw, region, lat, isCoast, h2, h3, make);
  }
  if (h1 < 0.60) {
    const e = pick(region.animals, h2);
    return make(e, 'animal', EMOJI_NAMES[e], `Native wildlife · ${region.name}`);
  }
  if (h1 < 0.78) {
    const e = pick(region.culture, h2);
    return make(e, 'culture', EMOJI_NAMES[e], `Regional culture · ${region.name}`);
  }
  if (h1 < 0.92) {
    const e = pick(region.food, h2);
    return make(e, 'food', EMOJI_NAMES[e], `Regional cuisine · ${region.name}`);
  }
  const e = pick(region.people, h2);
  return make(e, 'people', `People of ${region.name}`, `Daily life & diversity · ${region.name}`);
}

function resolveNatureEmoji(raw, region, lat, isCoast, h1, h2, make) {
  if (raw.ice > 0.22 || region.biome === 'ice' || Math.abs(lat) > 72) {
    return make(h1 < 0.6 ? '🧊' : '❄️', 'biome', 'Ice & Snow', `${region.name}`);
  }
  if (region.biome === 'alpine') {
    return make(h1 < 0.58 ? '🏔️' : (h1 < 0.82 ? '🌲' : '⛰️'), 'biome', 'Alpine Mountains', `${region.name}`);
  }
  if (raw.wetland > 0.22) {
    return make(h1 < 0.5 ? '🪷' : '🌿', 'plant', 'Wetlands', `OSM wetland · ${region.name}`);
  }
  if (raw.sand > 0.22 || region.biome === 'desert' || region.biome === 'outback_desert') {
    return make(h1 < 0.58 ? '🏜️' : pick(region.plants, h2), 'biome', 'Arid Biome', `${region.name}`);
  }
  if (isCoast && h1 < 0.5) {
    return make(Math.abs(lat) < 30 ? '🏝️' : '🏖️', 'biome', 'Coastline', `${region.name}`);
  }
  if (raw.farmland > 0.25) {
    return make('🌾', 'plant', 'Farmland', `OSM farmland · ${region.name}`);
  }
  if (raw.wood > 0.22) {
    const e = region.biome === 'tropical_rainforest' ? '🌴'
      : region.biome === 'boreal' ? '🌲' : '🌳';
    return make(e, 'plant', EMOJI_NAMES[e], `OSM woodland · ${region.name}`);
  }
  const e = pick(region.plants, h1);
  return make(e, 'plant', EMOJI_NAMES[e], `Regional flora · ${region.name}`);
}

/**
 * Averages 4 child raw cells into a parent raw cell (for hierarchical bottom-up collapse!).
 * Preserves fractional coverage means, unions top POIs/places/peaks/subclasses.
 */
export function averageRawCells(children) {
  let n = 0;
  const out = {
    water: 0, park: 0, building: 0, wood: 0, grass: 0, farmland: 0,
    sand: 0, ice: 0, wetland: 0, residential: 0, commercial: 0, transit: 0,
    waterClasses: null, subclasses: null, pois: null, overpassPois: null,
    places: null, peaks: null, airports: null, waterNames: null,
    fromMvt: false, averaged: true,
  };

  for (let i = 0; i < children.length; i++) {
    const c = children[i];
    if (!c) continue;
    n++;
    out.water += c.water || 0;
    out.park += c.park || 0;
    out.building += c.building || 0;
    out.wood += c.wood || 0;
    out.grass += c.grass || 0;
    out.farmland += c.farmland || 0;
    out.sand += c.sand || 0;
    out.ice += c.ice || 0;
    out.wetland += c.wetland || 0;
    out.residential += c.residential || 0;
    out.commercial += c.commercial || 0;
    out.transit += c.transit || 0;
    if (c.fromMvt) out.fromMvt = true;

    if (c.subclasses) {
      if (!out.subclasses) out.subclasses = new Set();
      for (const s of c.subclasses) out.subclasses.add(s);
    }
    if (c.waterClasses) {
      if (!out.waterClasses) out.waterClasses = new Set();
      for (const s of c.waterClasses) out.waterClasses.add(s);
    }
    for (const key of ['places', 'peaks', 'airports', 'pois', 'overpassPois', 'waterNames']) {
      if (c[key] && c[key].length) {
        if (!out[key]) out[key] = [];
        for (let k = 0; k < c[key].length && out[key].length < 8; k++) {
          out[key].push(c[key][k]);
        }
      }
    }
  }

  if (n > 0) {
    const inv = 1 / n;
    out.water *= inv; out.park *= inv; out.building *= inv;
    out.wood *= inv; out.grass *= inv; out.farmland *= inv;
    out.sand *= inv; out.ice *= inv; out.wetland *= inv;
    out.residential *= inv; out.commercial *= inv; out.transit *= inv;
  }
  return out;
}

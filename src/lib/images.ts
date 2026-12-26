export const HERO_IMAGE = '/src/assets/images/hero_indian_feast_1798266869351.jpg';

const CUISINE_IMAGE_MAP: Record<string, string> = {
  'North Indian': '/src/assets/images/cuisine_north_indian_1798266865287.jpg',
  'Mughlai': '/src/assets/images/cuisine_north_indian_1798266865287.jpg',
  'South Indian': '/src/assets/images/cuisine_south_indian_1798266867724.jpg',
  'Coastal': '/src/assets/images/cuisine_south_indian_1798266867724.jpg',
  'Biryani': '/src/assets/images/cuisine_biryani_1798266868719.jpg',
  'Street Food & Chaat': '/src/assets/images/cuisine_street_chaat_1798266870103.jpg',
  'Asian & Bowls': '/src/assets/images/cuisine_asian_bowls_1798266866670.jpg',
  'Cafe & Bakery': '/src/assets/images/cuisine_street_chaat_1798266870103.jpg',
};

export function getCuisineImage(cuisine: string): string {
  for (const [key, url] of Object.entries(CUISINE_IMAGE_MAP)) {
    if (cuisine.toLowerCase().includes(key.toLowerCase())) {
      return url;
    }
  }
  return CUISINE_IMAGE_MAP['North Indian'];
}

export const SHOWCASE_CUISINES = [
  { name: 'North Indian', image: '/src/assets/images/cuisine_north_indian_1798266865287.jpg', caption: 'Curries, tandoor & breads' },
  { name: 'South Indian', image: '/src/assets/images/cuisine_south_indian_1798266867724.jpg', caption: 'Crisp dosas & filter coffee' },
  { name: 'Biryani', image: '/src/assets/images/cuisine_biryani_1798266868719.jpg', caption: 'Slow-cooked clay handis' },
  { name: 'Street Food & Chaat', image: '/src/assets/images/cuisine_street_chaat_1798266870103.jpg', caption: 'Crisp puris & tikkas' },
  { name: 'Asian & Bowls', image: '/src/assets/images/cuisine_asian_bowls_1798266866670.jpg', caption: 'Wok noodles & momos' },
];

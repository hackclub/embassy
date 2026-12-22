// the first one is the default
export const banners = ['sunset', 'contours', 'stars'] as const;

export type Banner = (typeof banners)[number];

export const bannerLabels: Record<Banner, string> = {
  sunset: 'Sunset',
  contours: 'Map lines',
  stars: 'Starfield'
};

export function isBanner(value: string): value is Banner {
  return (banners as readonly string[]).includes(value);
}

export function bannerFrom(value: string): Banner {
  return isBanner(value) ? value : banners[0];
}

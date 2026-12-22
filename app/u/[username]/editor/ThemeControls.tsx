import BannerCanvas from '@/app/components/pixel/BannerCanvas';
import { bannerLabels, banners } from '@/lib/profile/banners';
import { accents } from '@/lib/profile/customise';
import type { Theme } from '@/lib/profile/decor';
import { accentRamps, accentSwatches } from '../accentStyles';
import { chosenClass, headingClass } from './controls';
import FontPicker from './FontPicker';

export default function ThemeControls({
  theme,
  username,
  onChange
}: {
  theme: Theme;
  username: string;
  onChange: (theme: Theme) => void;
}) {
  return (
    <>
      <h3 className={headingClass}>Colour</h3>
      <div className="flex flex-wrap gap-2">
        {accents.map((accent) => (
          <button
            key={accent}
            type="button"
            aria-label={accent}
            aria-pressed={theme.accent === accent}
            onClick={() => onChange({ ...theme, accent })}
            className={`size-9 rounded-md ${accentSwatches[accent]} ${theme.accent === accent ? chosenClass : ''}`}
          />
        ))}
      </div>
      <h3 className={headingClass}>Banner</h3>
      <div className="grid grid-cols-2 gap-2">
        {banners.map((banner) => (
          <button
            key={banner}
            type="button"
            aria-pressed={theme.banner === banner}
            onClick={() => onChange({ ...theme, banner })}
            className={`rounded-md p-1 text-xs ${theme.banner === banner ? chosenClass : ''}`}
          >
            <span className="block h-10">
              <BannerCanvas
                banner={banner}
                ramp={accentRamps[theme.accent]}
                seedText={username}
                cell={2}
              />
            </span>
            {bannerLabels[banner]}
          </button>
        ))}
      </div>
      <h3 className={headingClass}>Font</h3>
      <FontPicker
        name={username}
        value={theme.font}
        onChange={(font) => onChange({ ...theme, font })}
      />
    </>
  );
}

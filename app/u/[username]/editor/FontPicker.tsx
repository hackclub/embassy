import { fonts, type FontId } from '@/lib/profile/fonts';
import FitName from '../FitName';
import { profileFontClasses, profileFontSizes } from '../fonts';
import { buttonClass, chosenClass } from './controls';

export default function FontPicker({
  name,
  value,
  onChange
}: {
  name: string;
  value: FontId;
  onChange: (font: FontId) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {fonts.map((font) => (
        <button
          key={font.id}
          type="button"
          aria-label={font.label}
          aria-pressed={value === font.id}
          onClick={() => onChange(font.id)}
          className={`${buttonClass} min-w-0 py-1.5 ${value === font.id ? chosenClass : ''}`}
        >
          <span className="w-full min-w-0">
            <FitName
              as="span"
              name={name}
              className={`${profileFontClasses[font.id]} ${profileFontSizes[font.id].picker}`}
            />
          </span>
        </button>
      ))}
    </div>
  );
}

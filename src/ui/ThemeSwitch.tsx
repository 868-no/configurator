import { useEffect, useState } from 'react'
import { applyTheme, loadTheme, resolveTheme, saveTheme, type ThemeChoice } from '../theme'

// The theme choice, as in the map's Settings: one control of three segments.

const THEMES: [ThemeChoice, string][] = [['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark']]

export function ThemeSwitch() {
  const [choice, setChoice] = useState<ThemeChoice>(loadTheme)

  // Applies the choice, and follows the browser while the choice is "system".
  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: light)')
    const apply = () => applyTheme(resolveTheme(choice, query.matches))
    apply()
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [choice])

  const choose = (next: ThemeChoice) => {
    setChoice(next)
    saveTheme(next)
  }

  return (
    <div className="segmented" role="radiogroup" aria-label="Theme">
      {THEMES.map(([value, label]) => (
        <label key={value} title={value === 'system' ? "Follow your browser's light or dark setting" : undefined}>
          <input type="radio" name="theme" value={value} checked={choice === value} onChange={() => choose(value)} />
          <span>{label}</span>
        </label>
      ))}
    </div>
  )
}

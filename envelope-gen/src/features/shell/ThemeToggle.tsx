// Two-state colour scheme toggle (system ⇄ the opposite). Both states are in the markup; CSS shows the one that
// switches away from the scheme on screen, so the control stays right even before scripts run.
import { Moon, Sun } from 'lucide-react';
import { toggleScheme } from '../../state/theme';

export function ThemeToggle({ className = 'btn icon ghost' }: { className?: string }) {
  return (
    <button type="button" className={className + ' theme-toggle'} onClick={toggleScheme}>
      <span className="to-dark">
        <Moon size={20} strokeWidth={1.5} aria-hidden />
        <span className="sr-only">Switch to dark theme</span>
      </span>
      <span className="to-light">
        <Sun size={20} strokeWidth={1.5} aria-hidden />
        <span className="sr-only">Switch to light theme</span>
      </span>
    </button>
  );
}

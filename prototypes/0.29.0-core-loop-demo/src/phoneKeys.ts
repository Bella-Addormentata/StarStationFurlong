/**
 * ⌨️ A page of the SpacePhone that is a list of buttons, by keyboard, as the camera's
 * roll: Tab is the phone's own toggle, so ↑/↓ step through the buttons, wrapping; Enter
 * and Space press one. For the flight plans (flightPlansApp.ts) and the pack (packApp.ts).
 */

import { isFlightKey } from './freeFlightStick';

/** The page is on screen: its view is up and the phone is out. */
export function onScreen(host: HTMLElement): boolean {
  if (!host.classList.contains('active')) return false;
  const phone = host.closest<HTMLElement>('#spacephone-container');
  return !phone || phone.classList.contains('active');
}

/** A key that is held down on a button there presses it once: the next press has to be a new one. */
export function pressOnce(el: HTMLElement): void {
  el.addEventListener('keydown', (e) => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
  });
}

/** Once for each page. */
export function wireButtonKeys(host: HTMLElement): void {
  host.setAttribute('tabindex', '-1'); // focusable by script, never a tab stop
  // At a helm with the flight stick taken, the stick reads the arrows and
  // Space in the window's capture phase: the view is marked
  // `data-stick-aside` while it is on screen, so a key pressed in it is the
  // list's, and a flight key goes no further to the world (as the camera
  // roll does, cameraApp.ts wireCameraStick).
  const sync = () => {
    if (onScreen(host)) host.dataset.stickAside = '1';
    else delete host.dataset.stickAside;
  };
  const observer = new MutationObserver(sync);
  observer.observe(host, { attributes: true, attributeFilter: ['class'] });
  const phone = host.closest<HTMLElement>('#spacephone-container');
  if (phone) observer.observe(phone, { attributes: true, attributeFilter: ['class'] });
  sync();
  host.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (onScreen(host) && isFlightKey(e.code)) e.stopPropagation();
  });
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('button')];
    if (buttons.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = at < 0
      ? (e.key === 'ArrowDown' ? 0 : buttons.length - 1)
      : (at + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]!.focus({ preventScroll: true });
    buttons[next]!.scrollIntoView({ block: 'nearest' }); // as the camera roll does
  });
}

import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { tv } from 'tailwind-variants';

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

export { tv };

/** Short vibration on supporting devices (Android). No-op elsewhere. */
export function haptic(pattern: number | number[] = 10) {
	navigator.vibrate?.(pattern);
}

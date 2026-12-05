import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';
import { readSetting, writeSetting } from './storage';

/** Helles und dunkles Design. Standard folgt dem System. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  readonly dark = signal(this.initial());

  constructor() {
    this.apply(this.dark());
  }

  toggle(): void {
    this.dark.update((d) => !d);
    writeSetting('missal.theme', this.dark() ? 'dark' : 'light');
    this.apply(this.dark());
  }

  private initial(): boolean {
    const stored = readSetting('missal.theme');
    if (stored) return stored === 'dark';
    return (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches === true
    );
  }

  private apply(dark: boolean): void {
    this.document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  }
}

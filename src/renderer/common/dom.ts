export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export const svgIcon = (body: string, size = 24, className = '') =>
  `<svg${className ? ` class="${className}"` : ''} viewBox="0 0 ${size} ${size}" aria-hidden="true">${body}</svg>`;

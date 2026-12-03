import type { UiState } from '../../shared/ipc';
import { CHAT_SCALE_RANGE, type MaxQuality, type Settings, type ThemeMode } from '../../shared/types';
import { api, subscribeState } from '../common/api';
import { $ } from '../common/dom';

const form = $<HTMLFormElement>('form');
const field = <T extends Element | RadioNodeList>(name: keyof Settings) => form.elements.namedItem(name) as T;

const autoDegrade = field<HTMLInputElement>('autoDegrade');
const maxQuality = field<RadioNodeList>('maxQuality');
const chatKeepAlive = field<HTMLInputElement>('chatKeepAlive');
const theme = field<RadioNodeList>('theme');
const cleanBot = field<HTMLInputElement>('cleanBot');
const chatScale = $<HTMLOutputElement>('chatScale');
const scaleButtons = [...document.querySelectorAll<HTMLButtonElement>('.stepper button')];
let scale: number = CHAT_SCALE_RANGE.min;

function render({ settings }: UiState) {
  autoDegrade.checked = settings.autoDegrade;
  maxQuality.value = String(settings.maxQuality);
  theme.value = settings.theme;
  cleanBot.checked = settings.cleanBot;
  scale = settings.chatScale;
  chatScale.value = `${scale}%`;
  for (const btn of scaleButtons) {
    const next = scale + Number(btn.dataset.step) * CHAT_SCALE_RANGE.step;
    btn.disabled = next < CHAT_SCALE_RANGE.min || next > CHAT_SCALE_RANGE.max;
  }
  if (document.activeElement !== chatKeepAlive) chatKeepAlive.value = String(settings.chatKeepAlive);
}

form.addEventListener('change', () => {
  api.send({
    type: 'set-settings',
    settings: {
      autoDegrade: autoDegrade.checked,
      maxQuality: Number(maxQuality.value) as MaxQuality,
      chatKeepAlive: Math.round(Number(chatKeepAlive.value)),
      theme: theme.value as ThemeMode,
      cleanBot: cleanBot.checked,
    },
  });
});
form.addEventListener('submit', (e) => e.preventDefault());
for (const btn of scaleButtons) {
  btn.addEventListener('click', () => {
    api.send({ type: 'set-settings', settings: { chatScale: scale + Number(btn.dataset.step) * CHAT_SCALE_RANGE.step } });
  });
}

const close = () => api.send({ type: 'close-settings' });
$('backdrop').addEventListener('click', close);
$('close-btn').addEventListener('click', close);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') close();
});

api.onSettingsShown(() => {
  document.body.classList.add('replay');
  void document.body.offsetWidth;
  document.body.classList.remove('replay');
});

subscribeState(render);

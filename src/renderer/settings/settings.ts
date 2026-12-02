import type { UiState } from '../../shared/ipc';
import type { MaxQuality, Settings, ThemeMode } from '../../shared/types';
import { api } from '../common/api';

const form = document.getElementById('form') as HTMLFormElement;
const field = <T extends Element | RadioNodeList>(name: keyof Settings) => form.elements.namedItem(name) as T;

const audioFollowsChat = field<HTMLInputElement>('audioFollowsChat');
const autoDegrade = field<HTMLInputElement>('autoDegrade');
const maxQuality = field<RadioNodeList>('maxQuality');
const chatKeepAlive = field<HTMLInputElement>('chatKeepAlive');
const theme = field<RadioNodeList>('theme');

document.documentElement.dataset.platform = api.platform;

function render({ settings }: UiState) {
  audioFollowsChat.checked = settings.audioFollowsChat;
  autoDegrade.checked = settings.autoDegrade;
  maxQuality.value = String(settings.maxQuality);
  theme.value = settings.theme;
  if (document.activeElement !== chatKeepAlive) chatKeepAlive.value = String(settings.chatKeepAlive);
}

form.addEventListener('change', () => {
  api.send({
    type: 'set-settings',
    settings: {
      audioFollowsChat: audioFollowsChat.checked,
      autoDegrade: autoDegrade.checked,
      maxQuality: Number(maxQuality.value) as MaxQuality,
      chatKeepAlive: Math.round(Number(chatKeepAlive.value)),
      theme: theme.value as ThemeMode,
    },
  });
});
form.addEventListener('submit', (e) => e.preventDefault());

const close = () => api.send({ type: 'close-settings' });
document.getElementById('backdrop')!.addEventListener('click', close);
document.getElementById('close-btn')!.addEventListener('click', close);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') close();
});

api.onSettingsShown(() => {
  document.body.classList.add('replay');
  void document.body.offsetWidth;
  document.body.classList.remove('replay');
});

api.onState(render);
void api.getState().then((s) => s && render(s));

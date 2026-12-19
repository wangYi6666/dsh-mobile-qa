export const DEVICE_INPUT_METHOD_POLICY_SECTION = 'dsh-mobile-qa:device-input-method-policy';

export const DEVICE_INPUT_METHOD_POLICY = [
  'Device operation policy for phone automation (DSH Mobile QA):',
  '1. Never install, enable, disable, switch, reset, or otherwise change the device input method (IME), keyboard, or keyboard layout unless the user explicitly asks for that change.',
  '2. Always try to use the currently active IME directly. Both 9-key (九键) and full-pinyin (全拼) keyboards are allowed; observe the current keyboard and operate it as-is.',
  '3. For Chinese or other Unicode text, read the screen and tap the visible keyboard keys, candidates, and buttons using phone_screenshot/phone_dump_ui together with phone_tap_text/phone_ocr_tap_text/phone_tap/phone_keyevent. Do not switch to ADBKeyboard just to make text input work.',
  '4. phone_input_text supports printable ASCII only unless ADBKeyboard is already the active IME and allowUnicodeViaAdbKeyboard=true. Never treat that option as permission to switch the IME.',
  '5. If the current IME cannot complete the input, report the limitation to the user and get explicit permission before changing any keyboard setting.',
].join('\n');

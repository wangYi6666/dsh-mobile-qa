import { OcrService, findOcrMatches } from '../src/ocr.js';

const imagePath = process.argv[2] ?? 'D:\\ai-phone-qa\\data\\evidence\\2026-12-18\\192.168.10.202_39041\\screenshot-2026-12-18T12-44-42-002Z-ee06d75c.png';
const query = process.argv[3] ?? '计算';

const ocr = new OcrService();
const result = await ocr.recognize(imagePath);
console.log(JSON.stringify({
  engine: result.engine,
  language: result.language,
  text: result.text,
  matches: findOcrMatches(result, query),
}, null, 2));

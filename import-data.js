import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import https from 'https';
import http from 'http';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('Brak kluczy Supabase w .env');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

function parseCSV(content) {
  const lines = [];
  let line = '';
  let inQuotes = false;
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (c === '"') inQuotes = !inQuotes;
    else if (c === '\n' && !inQuotes) {
      if (line.trim()) lines.push(line);
      line = '';
    } else line += c;
  }
  if (line.trim()) lines.push(line);
  return lines;
}

function parseLine(line) {
  const values = [];
  let val = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuotes = !inQuotes;
    else if (c === ',' && !inQuotes) {
      values.push(val);
      val = '';
    } else val += c;
  }
  values.push(val);
  return values;
}

function slugify(text) {
  return text.toLowerCase().replace(/ł/g,'l').replace(/ą/g,'a').replace(/ć/g,'c')
    .replace(/ę/g,'e').replace(/ń/g,'n').replace(/ó/g,'o').replace(/ś/g,'s')
    .replace(/ź|ż/g,'z').replace(/\s+/g,'-').replace(/[^\w\-]/g,'').replace(/-+/g,'-');
}

async function downloadImage(url, filepath) {
  if (!url) return null;
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https') ? https : http;
    const dir = path.dirname(filepath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const file = fs.createWriteStream(filepath);
    protocol.get(url, res => {
      if (res.statusCode === 200) {
        res.pipe(file);
        file.on('finish', () => { file.close(); resolve(); });
      } else {
        fs.unlink(filepath, () => {});
        reject(`Status: ${res.statusCode}`);
      }
    }).on('error', err => {
      fs.unlink(filepath, () => {});
      reject(err);
    });
  });
}

async function main() {
  console.log('=== IMPORT OFERT ===\n');
  const file = path.join(__dirname, 'offers_full_130.csv');
  if (!fs.existsSync(file)) {
    console.error('Brak pliku: offers_full_130.csv');
    return;
  }

  const content = fs.readFileSync(file, 'utf-8');
  const lines = parseCSV(content);
  const headers = parseLine(lines[0]);
  console.log(`Znaleziono ${lines.length - 1} ofert`);

  for (let i = 1; i < lines.length; i++) {
    try {
      const row = {};
      parseLine(lines[i]).forEach((v, idx) => row[headers[idx]] = v);
      const { title, type, price, location, size, url, image_url } = row;

      let image = null;
      if (image_url) {
        try {
          const name = `${slugify(url.split('/').pop() || i)}.jpg`;
          await downloadImage(image_url, path.join(__dirname, 'public', 'media', 'offers', name));
          image = name;
        } catch (e) {
          console.log(`Brak zdjęcia: ${i}`);
        }
      }

      const data = {
        title: title || `${type} · ${location}`,
        type: type || 'mieszkanie',
        price: parseFloat(price.replace(/[^\d]/g, '')) || 0,
        location: location || '',
        size: size ? parseFloat(size.replace(/[^\d.,]/g, '').replace(',', '.')) : null,
        url,
        featured_image: image,
        status: 'published'
      };

      const { data: exists } = await supabase.from('offers').select('id').eq('url', url).maybeSingle();
      if (exists) {
        await supabase.from('offers').update(data).eq('url', url);
        console.log(`Zaktualizowano: ${data.title}`);
      } else {
        await supabase.from('offers').insert(data);
        console.log(`Dodano: ${data.title}`);
      }
    } catch (e) {
      console.error(`Błąd w linii ${i}:`, e.message);
    }
  }
  console.log('\n=== IMPORT ZAKOŃCZONY ===');
}

main().catch(console.error);
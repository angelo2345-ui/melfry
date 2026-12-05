/*
 * Script para subir vehículos con sus imágenes a Supabase.
 * Simula la carga manual que harías desde el panel de admin.
 *
 * Uso:
 *   node scripts/upload-vehicles.js <email> <password>
 *
 * Lee las credenciales de Supabase desde frontend/.env
 * (REACT_APP_SUPABASE_URL y REACT_APP_SUPABASE_ANON_KEY).
 */
require("dotenv").config({ path: "./frontend/.env" });

const fs = require("fs");
const path = require("path");
const { createClient } = require(path.join(__dirname, "..", "frontend", "node_modules", "@supabase", "supabase-js"));

const VEHICLES_DIR = path.join(__dirname, "..", "frontend", "src", "vehiculos");
const BUCKET = "vehicles";

const [, , email, password] = process.argv;

if (!email || !password) {
  console.error("Uso: node scripts/upload-vehicles.js <email> <password>");
  process.exit(1);
}

const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
const supabaseAnonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error("Faltan REACT_APP_SUPABASE_URL o REACT_APP_SUPABASE_ANON_KEY en frontend/.env");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { persistSession: false },
});

// Tarifas por categoría (USD)
const RATES = {
  "Sedán": { daily: 58.33, weekly: 350, deposit: 83.33 },
  "SUV": { daily: 91.67, weekly: 550, deposit: 133.33 },
  "Compacto": { daily: 46.67, weekly: 283.33, deposit: 66.67 },
  "Deportivo": { daily: 150, weekly: 900, deposit: 250 },
  "Camioneta": { daily: 116.67, weekly: 700, deposit: 166.67 },
  "Eléctrico": { daily: 150, weekly: 900, deposit: 250 },
};

// Mapeo manual de cada carpeta a (marca, modelo, año, categoría)
const VEHICLE_MAP = {
  "2022 Honda Civic": { brand: "Honda", model: "Civic", year: 2022, category: "Sedán" },
  "2024 Chevrolet Tahoe": { brand: "Chevrolet", model: "Tahoe", year: 2024, category: "SUV" },
  "Grand cherokee 2026": { brand: "Jeep", model: "Grand Cherokee", year: 2026, category: "SUV" },
  "Hyundai Venue 2022": { brand: "Hyundai", model: "Venue", year: 2022, category: "SUV" },
  "Mercedes-Benz GLE 63 AMG S COUPE 2022": { brand: "Mercedes-Benz", model: "GLE 63 AMG S Coupé", year: 2022, category: "SUV" },
  "cadillac escalade 2026": { brand: "Cadillac", model: "Escalade", year: 2026, category: "SUV" },
  "crv 2024 hibrida": { brand: "Honda", model: "CR-V Híbrida", year: 2024, category: "SUV" },
  "crv 2024 normal": { brand: "Honda", model: "CR-V", year: 2024, category: "SUV" },
  "hyundai tucson 2023": { brand: "Hyundai", model: "Tucson", year: 2023, category: "SUV" },
  "kia sorento 2026": { brand: "Kia", model: "Sorento", year: 2026, category: "SUV" },
  "kia sportage 2025": { brand: "Kia", model: "Sportage", year: 2025, category: "SUV" },
  "lexus lx600 2025": { brand: "Lexus", model: "LX 600", year: 2025, category: "SUV" },
  "toyota corrolla se 2021": { brand: "Toyota", model: "Corolla SE", year: 2021, category: "Sedán" },
};

function listImages(folder) {
  return fs.readdirSync(folder)
    .filter((f) => /\.(jpg|jpeg|png|webp|avif)$/i)
    .map((f) => path.join(folder, f));
}

async function uploadImage(filePath) {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  const fileBuffer = fs.readFileSync(filePath);

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(fileName, fileBuffer, {
      contentType: `image/${ext === "jpg" ? "jpeg" : ext}`,
      cacheControl: "3600",
      upsert: false,
    });

  if (error) throw new Error(`Error subiendo ${path.basename(filePath)}: ${error.message}`);

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(fileName);
  return data.publicUrl;
}

async function main() {
  console.log("Iniciando sesión en Supabase...");
  const { data: { session }, error: signInError } = await supabase.auth.signInWithPassword({ email, password });
  if (signInError) {
    console.error("No se pudo iniciar sesión:", signInError.message);
    process.exit(1);
  }
  console.log("Sesión iniciada.");

  const folders = fs.readdirSync(VEHICLES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  console.log(`\nEncontradas ${folders.length} carpetas de vehículos.\n`);

  for (const folderName of folders) {
    const meta = VEHICLE_MAP[folderName];
    if (!meta) {
      console.warn(`⚠ Saltando carpeta sin mapeo: ${folderName}`);
      continue;
    }

    const folderPath = path.join(VEHICLES_DIR, folderName);
    const imagePaths = listImages(folderPath);
    if (imagePaths.length === 0) {
      console.warn(`⚠ Sin imágenes en: ${folderName}`);
      continue;
    }

    try {
      console.log(`Subiendo ${imagePaths.length} imagen(es) de ${folderName}`);
      const imageUrls = [];
      for (const imgPath of imagePaths) {
        console.log(`  - ${path.basename(imgPath)}`);
        const url = await uploadImage(imgPath);
        imageUrls.push(url);
      }

      const rates = RATES[meta.category] || RATES["Sedán"];

      const payload = {
        brand: meta.brand,
        model: meta.model,
        year: meta.year,
        category: meta.category,
        transmission: "Automática",
        fuel: "Gasolina",
        seats: 5,
        daily_rate: rates.daily,
        weekly_rate: rates.weekly,
        deposit: rates.deposit,
        currency_code: "USD",
        status: "disponible",
        image_url: imageUrls[0],
        images: imageUrls,
        specs: ["Aire acondicionado", "Bluetooth", "Cámara de reversa"],
        featured: true,
      };

      const { error: insertError } = await supabase.from("vehicles").insert([payload]);
      if (insertError) {
        console.error(`✗ Error creando ${meta.brand} ${meta.model}: ${insertError.message}`);
        continue;
      }

      console.log(`✓ Creado: ${meta.brand} ${meta.model} ${meta.year} (${meta.category}) — ${imageUrls.length} fotos`);
    } catch (err) {
      console.error(`✗ Error en ${folderName}: ${err.message}`);
    }
  }

  await supabase.auth.signOut();
  console.log("\n¡Listo! Vehículos subidos correctamente.");
}

main().catch((err) => {
  console.error("Error inesperado:", err);
  process.exit(1);
});

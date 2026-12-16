// Datos públicos del proyecto de Supabase. La clave publicable puede estar en la página:
// la seguridad la ponen las reglas de la base de datos (RLS), no esta clave.
export const SUPABASE_URL = "https://suxoaodgoyempshuohfv.supabase.co";
export const SUPABASE_KEY = "sb_publishable_FL0YKNeZFjd7YK8rSIn7nw_RzsyTy6k";

// Microsoft Clarity (medir qué se usa). Vacío = apagado. El ID sale en clarity.microsoft.com → Settings → Overview.
export const CLARITY_ID = "z63nljyeoc";

// Fotos en novedades y tareas. false = se ocultan los botones para agregar fotos.
// No se borra nada: las fotos ya guardadas se siguen viendo y se puede volver a encender.
export const FOTOS_ACTIVAS = true;

// Check-in con fotos del documento: dirección de la app web de Apps Script (apps-script/checkin),
// la que termina en /exec. Vacío = apagado. Además el administrador lo enciende por hotel en Ajustes → Módulos.
export const CHECKIN_URL = "https://script.google.com/macros/s/AKfycbwo7_l3sUzCif9N9GRqVPujpXhrHeMSOpVyvuW9o4Zvi8HvXUTcII4EVSm6cOwhOdzR/exec";

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.118.0";
import { hasSupabaseConfig, supabaseAnonKey, supabaseUrl } from "./supabase-config.js";

export const supabase = hasSupabaseConfig()
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

import {result} from '../../../lib/security/http';
import {isSupabaseConfigured} from '../../../lib/supabase/env';
import {configuredProvider} from '../../../domains/intelligence/provider';
export function GET(){
  let aiConfigured = false;
  try { aiConfigured = configuredProvider().configured; } catch { /* Invalid selections are unavailable. */ }
  return result({configured:isSupabaseConfigured(),aiConfigured});
}

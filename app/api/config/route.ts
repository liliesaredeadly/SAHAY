import {result} from '../../../lib/security/http';
import {isSupabaseConfigured} from '../../../lib/supabase/env';
export function GET(){return result({configured:isSupabaseConfigured(),aiConfigured:!!(process.env.MODEL_API_KEY||process.env.LLAMA_API_KEY)});}

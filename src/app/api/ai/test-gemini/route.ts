import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export async function GET() {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!
    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // Fetch active flows and their triggers
    const { data: flows, error: flowsErr } = await supabase
      .from('flows')
      .select('id, name, status, trigger_type, trigger_config')

    // Fetch automations
    const { data: automations, error: autoErr } = await supabase
      .from('automations')
      .select('*')

    // Fetch active flow runs
    const { data: flowRuns } = await supabase
      .from('flow_runs')
      .select('*')
      .eq('status', 'active')

    return NextResponse.json({
      flows,
      flowsError: flowsErr?.message,
      automations,
      automationsError: autoErr?.message,
      activeFlowRuns: flowRuns
    })
  } catch (err: any) {
    return NextResponse.json({ error: err.message })
  }
}

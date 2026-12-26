export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      admin_action_rate_limit: {
        Row: {
          bucket: string
          count: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          count?: number
          window_start?: string
        }
        Update: {
          bucket?: string
          count?: number
          window_start?: string
        }
        Relationships: []
      }
      admin_audit_log: {
        Row: {
          actor_name: string
          actor_user_id: string | null
          created_at: string
          event_type: string
          id: string
          payload: NonNullable<Json>
          target_id: string | null
          target_type: string | null
        }
        ComputedFields: never
        Insert: {
          actor_name: string
          actor_user_id?: string | null
          created_at?: string
          event_type: string
          id?: string
          payload?: NonNullable<Json>
          target_id?: string | null
          target_type?: string | null
        }
        Update: {
          actor_name?: string
          actor_user_id?: string | null
          created_at?: string
          event_type?: string
          id?: string
          payload?: NonNullable<Json>
          target_id?: string | null
          target_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admin_audit_log_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_consents: {
        Row: {
          answered_at: string
          granted: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answered_at?: string
          granted: boolean
          user_id: string
        }
        Update: {
          answered_at?: string
          granted?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_consents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      apns_tokens: {
        Row: {
          created_at: string
          environment: string | null
          id: string
          last_used_at: string | null
          token: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          environment?: string | null
          id?: string
          last_used_at?: string | null
          token: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          environment?: string | null
          id?: string
          last_used_at?: string | null
          token?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "apns_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      bingo_bango_bongo_holes: {
        Row: {
          bango_user_id: string | null
          bingo_user_id: string | null
          bongo_user_id: string | null
          created_at: string
          entered_by: string
          game_id: string
          hole_number: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bango_user_id?: string | null
          bingo_user_id?: string | null
          bongo_user_id?: string | null
          created_at?: string
          entered_by: string
          game_id: string
          hole_number: number
          updated_at?: string
        }
        Update: {
          bango_user_id?: string | null
          bingo_user_id?: string | null
          bongo_user_id?: string | null
          created_at?: string
          entered_by?: string
          game_id?: string
          hole_number?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bingo_bango_bongo_holes_bango_user_id_fkey"
            columns: ["bango_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bingo_bango_bongo_holes_bingo_user_id_fkey"
            columns: ["bingo_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bingo_bango_bongo_holes_bongo_user_id_fkey"
            columns: ["bongo_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bingo_bango_bongo_holes_entered_by_fkey"
            columns: ["entered_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bingo_bango_bongo_holes_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      club_invitations: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          expires_at: string
          group_id: string
          id: string
          invited_by: string | null
          token: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          expires_at?: string
          group_id: string
          id?: string
          invited_by?: string | null
          token: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          group_id?: string
          id?: string
          invited_by?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_invitations_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_messages: {
        Row: {
          attachment_count: number
          body_text: string
          created_at: string
          from_address: string
          from_name: string | null
          github_issue_number: number | null
          handled_at: string | null
          handled_by: string | null
          id: string
          message_id: string | null
          received_at: string
          replied_at: string | null
          reply_text: string | null
          resend_email_id: string
          subject: string | null
        }
        ComputedFields: never
        Insert: {
          attachment_count?: number
          body_text: string
          created_at?: string
          from_address: string
          from_name?: string | null
          github_issue_number?: number | null
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          message_id?: string | null
          received_at: string
          replied_at?: string | null
          reply_text?: string | null
          resend_email_id: string
          subject?: string | null
        }
        Update: {
          attachment_count?: number
          body_text?: string
          created_at?: string
          from_address?: string
          from_name?: string | null
          github_issue_number?: number | null
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          message_id?: string | null
          received_at?: string
          replied_at?: string | null
          reply_text?: string | null
          resend_email_id?: string
          subject?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contact_messages_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      content_reports: {
        Row: {
          created_at: string
          handled_at: string | null
          handled_by: string | null
          id: string
          note: string | null
          reason: string
          reporter_id: string
          target_game_id: string | null
          target_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          note?: string | null
          reason: string
          reporter_id: string
          target_game_id?: string | null
          target_user_id?: string | null
        }
        Update: {
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          note?: string | null
          reason?: string
          reporter_id?: string
          target_game_id?: string | null
          target_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "content_reports_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reports_target_game_id_fkey"
            columns: ["target_game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reports_target_user_id_fkey"
            columns: ["target_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      course_change_proposals: {
        Row: {
          course_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          payload: NonNullable<Json>
          proposed_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          payload: NonNullable<Json>
          proposed_by?: string | null
          status?: string
        }
        Update: {
          course_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          payload?: NonNullable<Json>
          proposed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_change_proposals_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_change_proposals_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_change_proposals_proposed_by_fkey"
            columns: ["proposed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      course_holes: {
        Row: {
          course_id: string
          hole_number: number
          par_juniors: number
          par_ladies: number
          par_mens: number
          stroke_index: number
        }
        ComputedFields: never
        Insert: {
          course_id: string
          hole_number: number
          par_juniors: number
          par_ladies: number
          par_mens: number
          stroke_index: number
        }
        Update: {
          course_id?: string
          hole_number?: number
          par_juniors?: number
          par_ladies?: number
          par_mens?: number
          stroke_index?: number
        }
        Relationships: [
          {
            foreignKeyName: "course_holes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      course_position_reports: {
        Row: {
          course_id: string
          created_at: string
          lat: number
          lng: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          lat: number
          lng: number
          user_id: string
        }
        Update: {
          course_id?: string
          created_at?: string
          lat?: number
          lng?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_position_reports_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_position_reports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          created_at: string
          created_by: string | null
          fixed_at: string | null
          fixed_by: string | null
          id: string
          lat: number | null
          lng: number | null
          name: string
          nine_holes: boolean
          position_checked_at: string | null
          position_source: string | null
          slug: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          fixed_at?: string | null
          fixed_by?: string | null
          id?: string
          lat?: number | null
          lng?: number | null
          name: string
          nine_holes?: boolean
          position_checked_at?: string | null
          position_source?: string | null
          slug?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          fixed_at?: string | null
          fixed_by?: string | null
          id?: string
          lat?: number | null
          lng?: number | null
          name?: string
          nine_holes?: boolean
          position_checked_at?: string | null
          position_source?: string | null
          slug?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "courses_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_fixed_by_fkey"
            columns: ["fixed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      cup_lineup_sessions: {
        Row: {
          created_at: string
          created_by: string | null
          format: string
          id: string
          revealed_at: string | null
          session_index: number
          slot_count: number
          team_1_submitted_at: string | null
          team_1_submitted_by: string | null
          team_2_submitted_at: string | null
          team_2_submitted_by: string | null
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          format: string
          id?: string
          revealed_at?: string | null
          session_index: number
          slot_count: number
          team_1_submitted_at?: string | null
          team_1_submitted_by?: string | null
          team_2_submitted_at?: string | null
          team_2_submitted_by?: string | null
          tournament_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          format?: string
          id?: string
          revealed_at?: string | null
          session_index?: number
          slot_count?: number
          team_1_submitted_at?: string | null
          team_1_submitted_by?: string | null
          team_2_submitted_at?: string | null
          team_2_submitted_by?: string | null
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cup_lineup_sessions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cup_lineup_sessions_team_1_submitted_by_fkey"
            columns: ["team_1_submitted_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cup_lineup_sessions_team_2_submitted_by_fkey"
            columns: ["team_2_submitted_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cup_lineup_sessions_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      cup_lineup_slots: {
        Row: {
          created_at: string
          id: string
          seat: number
          session_id: string
          slot_index: number
          team_number: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          seat: number
          session_id: string
          slot_index: number
          team_number: number
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          seat?: number
          session_id?: string
          slot_index?: number
          team_number?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cup_lineup_slots_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "cup_lineup_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cup_lineup_slots_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      fcm_tokens: {
        Row: {
          created_at: string
          id: string
          last_used_at: string | null
          token: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_used_at?: string | null
          token: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          last_used_at?: string | null
          token?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fcm_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      format_intent_mapping: {
        Row: {
          created_at: string
          format_slug: string
          intent: string
          is_primary: boolean
          is_visible: boolean
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          format_slug: string
          intent: string
          is_primary?: boolean
          is_visible?: boolean
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          format_slug?: string
          intent?: string
          is_primary?: boolean
          is_visible?: boolean
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "format_intent_mapping_format_slug_fkey"
            columns: ["format_slug"]
            isOneToOne: false
            referencedRelation: "formats"
            referencedColumns: ["slug"]
          },
        ]
      }
      formats: {
        Row: {
          created_at: string
          icon_key: string
          is_active: boolean
          is_cup_eligible: boolean
          scoring_module: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          icon_key: string
          is_active?: boolean
          is_cup_eligible?: boolean
          scoring_module: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          icon_key?: string
          is_active?: boolean
          is_cup_eligible?: boolean
          scoring_module?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      friendships: {
        Row: {
          addressee_id: string
          by_email: boolean
          created_at: string
          id: string
          requester_id: string
          responded_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          addressee_id: string
          by_email?: boolean
          created_at?: string
          id?: string
          requester_id: string
          responded_at?: string | null
          status?: string
        }
        Update: {
          addressee_id?: string
          by_email?: boolean
          created_at?: string
          id?: string
          requester_id?: string
          responded_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "friendships_addressee_id_fkey"
            columns: ["addressee_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "friendships_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      game_gir_claims: {
        Row: {
          entered_by: string
          flight_number: number
          game_id: string
          hit: boolean
          hole_number: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          entered_by: string
          flight_number: number
          game_id: string
          hit: boolean
          hole_number: number
          updated_at?: string
          user_id: string
        }
        Update: {
          entered_by?: string
          flight_number?: number
          game_id?: string
          hit?: boolean
          hole_number?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_gir_claims_entered_by_fkey"
            columns: ["entered_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_gir_claims_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_gir_claims_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      game_players: {
        Row: {
          accepted_at: string | null
          approved_at: string | null
          approved_by_user_id: string | null
          course_handicap: number | null
          deliver_reminder_sent_at: string | null
          flight_number: number | null
          full_course_handicap: number | null
          game_id: string
          handed_over_at: string | null
          marker_user_id: string | null
          paid_at: string | null
          raw_course_handicap: number | null
          rejection_reason: string | null
          result_summary: Json | null
          score_differential: number | null
          signup_source: string | null
          submitted_at: string | null
          submitted_by_user_id: string | null
          team_number: number | null
          tee_box_id: string | null
          tee_gender: Database["public"]["Enums"]["player_tee_gender"]
          user_id: string
          withdrawn_at: string | null
          withdrawn_by_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          approved_at?: string | null
          approved_by_user_id?: string | null
          course_handicap?: number | null
          deliver_reminder_sent_at?: string | null
          flight_number?: number | null
          full_course_handicap?: number | null
          game_id: string
          handed_over_at?: string | null
          marker_user_id?: string | null
          paid_at?: string | null
          raw_course_handicap?: number | null
          rejection_reason?: string | null
          result_summary?: Json | null
          score_differential?: number | null
          signup_source?: string | null
          submitted_at?: string | null
          submitted_by_user_id?: string | null
          team_number?: number | null
          tee_box_id?: string | null
          tee_gender?: Database["public"]["Enums"]["player_tee_gender"]
          user_id: string
          withdrawn_at?: string | null
          withdrawn_by_user_id?: string | null
        }
        Update: {
          accepted_at?: string | null
          approved_at?: string | null
          approved_by_user_id?: string | null
          course_handicap?: number | null
          deliver_reminder_sent_at?: string | null
          flight_number?: number | null
          full_course_handicap?: number | null
          game_id?: string
          handed_over_at?: string | null
          marker_user_id?: string | null
          paid_at?: string | null
          raw_course_handicap?: number | null
          rejection_reason?: string | null
          result_summary?: Json | null
          score_differential?: number | null
          signup_source?: string | null
          submitted_at?: string | null
          submitted_by_user_id?: string | null
          team_number?: number | null
          tee_box_id?: string | null
          tee_gender?: Database["public"]["Enums"]["player_tee_gender"]
          user_id?: string
          withdrawn_at?: string | null
          withdrawn_by_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "game_players_approved_by_user_id_fkey"
            columns: ["approved_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_players_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_players_marker_user_id_fkey"
            columns: ["marker_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_players_submitted_by_user_id_fkey"
            columns: ["submitted_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_players_tee_box_id_fkey"
            columns: ["tee_box_id"]
            isOneToOne: false
            referencedRelation: "tee_boxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_players_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_players_withdrawn_by_user_id_fkey"
            columns: ["withdrawn_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      game_registration_requests: {
        Row: {
          brought_by_user_id: string | null
          created_at: string
          decided_at: string | null
          decided_by_user_id: string | null
          game_id: string
          id: string
          is_team_captain: boolean
          message: string | null
          rejection_reason: string | null
          status: Database["public"]["Enums"]["registration_request_status"]
          team_name: string | null
          team_request_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brought_by_user_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by_user_id?: string | null
          game_id: string
          id?: string
          is_team_captain?: boolean
          message?: string | null
          rejection_reason?: string | null
          status?: Database["public"]["Enums"]["registration_request_status"]
          team_name?: string | null
          team_request_id?: string | null
          user_id: string
        }
        Update: {
          brought_by_user_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by_user_id?: string | null
          game_id?: string
          id?: string
          is_team_captain?: boolean
          message?: string | null
          rejection_reason?: string | null
          status?: Database["public"]["Enums"]["registration_request_status"]
          team_name?: string | null
          team_request_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_registration_requests_brought_by_user_id_fkey"
            columns: ["brought_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_registration_requests_decided_by_user_id_fkey"
            columns: ["decided_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_registration_requests_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_registration_requests_team_request_id_fkey"
            columns: ["team_request_id"]
            isOneToOne: false
            referencedRelation: "game_registration_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_registration_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      game_side_claims: {
        Row: {
          category: string
          distance_m: number | null
          entered_by: string
          flight_number: number
          game_id: string
          hole_number: number
          updated_at: string
          winner_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          distance_m?: number | null
          entered_by: string
          flight_number: number
          game_id: string
          hole_number: number
          updated_at?: string
          winner_user_id?: string | null
        }
        Update: {
          category?: string
          distance_m?: number | null
          entered_by?: string
          flight_number?: number
          game_id?: string
          hole_number?: number
          updated_at?: string
          winner_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "game_side_claims_entered_by_fkey"
            columns: ["entered_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_side_claims_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_side_claims_winner_user_id_fkey"
            columns: ["winner_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      game_side_winners: {
        Row: {
          category: string
          decided_at: string
          game_id: string
          position: number
          winner_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          decided_at?: string
          game_id: string
          position: number
          winner_user_id?: string | null
        }
        Update: {
          category?: string
          decided_at?: string
          game_id?: string
          position?: number
          winner_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "game_side_winners_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_side_winners_winner_user_id_fkey"
            columns: ["winner_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      games: {
        Row: {
          auto_start_blocked_notified_at: string | null
          ceremony_step: number | null
          course_id: string | null
          created_at: string
          created_by: string | null
          cup_tie_points: number | null
          cup_win_points: number | null
          delivered_outside_window: boolean
          ended_at: string | null
          entry_fee_kr: number
          evening_reminder: boolean
          finish_pipeline_at: string | null
          foursomes_side1_tee_starter_user_id: string | null
          foursomes_side2_tee_starter_user_id: string | null
          game_mode: string
          group_id: string | null
          hcp_allowance_pct: number
          hcp_max_strokes: number | null
          hole_from: number
          hole_segment: string
          hole_to: number
          id: string
          is_round_card: boolean
          league_round_id: string | null
          let_friends_skip_gate: boolean
          mode_config: NonNullable<Json>
          name: string
          organizer_all_delivered_notified_at: string | null
          organizer_evening_notice_sent_at: string | null
          organizer_stale_reminder_sent_at: string | null
          payment_link: string | null
          player_evening_reminder_sent_at: string | null
          prizes: NonNullable<Json>
          registration_cap: number | null
          registration_mode: Database["public"]["Enums"]["registration_mode"]
          registration_type: Database["public"]["Enums"]["registration_type"]
          repeat_weekly: boolean
          repeated_from_game_id: string | null
          require_peer_approval: boolean
          round_report: string | null
          scheduled_tee_off_at: string | null
          score_visibility: string
          short_id: string
          side_ctp_count: number
          side_ctp_holes: number[] | null
          side_disabled_categories: string[]
          side_ld_count: number
          side_ld_holes: number[] | null
          side_tournament_enabled: boolean
          signup_deadline: string | null
          signups_closed_at: string | null
          source_game_id: string | null
          spectate_token: string | null
          start_type: string
          started_at: string | null
          status: Database["public"]["Enums"]["game_status"]
          team_names: NonNullable<Json>
          tee_box_id: string | null
          tee_interval_minutes: number | null
          timezone: string
          tournament_id: string | null
          tournament_match_label: string | null
          waitlist_enabled: boolean
          tee_off_local: string | null
        }
        ComputedFields: "tee_off_local"
        Insert: {
          auto_start_blocked_notified_at?: string | null
          ceremony_step?: number | null
          course_id?: string | null
          created_at?: string
          created_by?: string | null
          cup_tie_points?: number | null
          cup_win_points?: number | null
          delivered_outside_window?: boolean
          ended_at?: string | null
          entry_fee_kr?: number
          evening_reminder?: boolean
          finish_pipeline_at?: string | null
          foursomes_side1_tee_starter_user_id?: string | null
          foursomes_side2_tee_starter_user_id?: string | null
          game_mode: string
          group_id?: string | null
          hcp_allowance_pct?: number
          hcp_max_strokes?: number | null
          hole_from?: number
          hole_segment?: string
          hole_to?: number
          id?: string
          is_round_card?: boolean
          league_round_id?: string | null
          let_friends_skip_gate?: boolean
          mode_config?: NonNullable<Json>
          name: string
          organizer_all_delivered_notified_at?: string | null
          organizer_evening_notice_sent_at?: string | null
          organizer_stale_reminder_sent_at?: string | null
          payment_link?: string | null
          player_evening_reminder_sent_at?: string | null
          prizes?: NonNullable<Json>
          registration_cap?: number | null
          registration_mode?: Database["public"]["Enums"]["registration_mode"]
          registration_type?: Database["public"]["Enums"]["registration_type"]
          repeat_weekly?: boolean
          repeated_from_game_id?: string | null
          require_peer_approval?: boolean
          round_report?: string | null
          scheduled_tee_off_at?: string | null
          score_visibility?: string
          short_id?: string
          side_ctp_count?: number
          side_ctp_holes?: number[] | null
          side_disabled_categories?: string[]
          side_ld_count?: number
          side_ld_holes?: number[] | null
          side_tournament_enabled?: boolean
          signup_deadline?: string | null
          signups_closed_at?: string | null
          source_game_id?: string | null
          spectate_token?: string | null
          start_type?: string
          started_at?: string | null
          status?: Database["public"]["Enums"]["game_status"]
          team_names?: NonNullable<Json>
          tee_box_id?: string | null
          tee_interval_minutes?: number | null
          timezone?: string
          tournament_id?: string | null
          tournament_match_label?: string | null
          waitlist_enabled?: boolean
        }
        Update: {
          auto_start_blocked_notified_at?: string | null
          ceremony_step?: number | null
          course_id?: string | null
          created_at?: string
          created_by?: string | null
          cup_tie_points?: number | null
          cup_win_points?: number | null
          delivered_outside_window?: boolean
          ended_at?: string | null
          entry_fee_kr?: number
          evening_reminder?: boolean
          finish_pipeline_at?: string | null
          foursomes_side1_tee_starter_user_id?: string | null
          foursomes_side2_tee_starter_user_id?: string | null
          game_mode?: string
          group_id?: string | null
          hcp_allowance_pct?: number
          hcp_max_strokes?: number | null
          hole_from?: number
          hole_segment?: string
          hole_to?: number
          id?: string
          is_round_card?: boolean
          league_round_id?: string | null
          let_friends_skip_gate?: boolean
          mode_config?: NonNullable<Json>
          name?: string
          organizer_all_delivered_notified_at?: string | null
          organizer_evening_notice_sent_at?: string | null
          organizer_stale_reminder_sent_at?: string | null
          payment_link?: string | null
          player_evening_reminder_sent_at?: string | null
          prizes?: NonNullable<Json>
          registration_cap?: number | null
          registration_mode?: Database["public"]["Enums"]["registration_mode"]
          registration_type?: Database["public"]["Enums"]["registration_type"]
          repeat_weekly?: boolean
          repeated_from_game_id?: string | null
          require_peer_approval?: boolean
          round_report?: string | null
          scheduled_tee_off_at?: string | null
          score_visibility?: string
          short_id?: string
          side_ctp_count?: number
          side_ctp_holes?: number[] | null
          side_disabled_categories?: string[]
          side_ld_count?: number
          side_ld_holes?: number[] | null
          side_tournament_enabled?: boolean
          signup_deadline?: string | null
          signups_closed_at?: string | null
          source_game_id?: string | null
          spectate_token?: string | null
          start_type?: string
          started_at?: string | null
          status?: Database["public"]["Enums"]["game_status"]
          team_names?: NonNullable<Json>
          tee_box_id?: string | null
          tee_interval_minutes?: number | null
          timezone?: string
          tournament_id?: string | null
          tournament_match_label?: string | null
          waitlist_enabled?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "games_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_foursomes_side1_tee_starter_user_id_fkey"
            columns: ["foursomes_side1_tee_starter_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_foursomes_side2_tee_starter_user_id_fkey"
            columns: ["foursomes_side2_tee_starter_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_league_round_id_fkey"
            columns: ["league_round_id"]
            isOneToOne: false
            referencedRelation: "league_rounds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_repeated_from_game_id_fkey"
            columns: ["repeated_from_game_id"]
            isOneToOne: true
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_source_game_id_fkey"
            columns: ["source_game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_tee_box_id_fkey"
            columns: ["tee_box_id"]
            isOneToOne: false
            referencedRelation: "tee_boxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      green_pins: {
        Row: {
          accuracy_m: number | null
          course_id: string
          created_at: string
          hole_number: number
          id: string
          lat: number
          lng: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          accuracy_m?: number | null
          course_id: string
          created_at?: string
          hole_number: number
          id?: string
          lat: number
          lng: number
          user_id?: string | null
        }
        Update: {
          accuracy_m?: number | null
          course_id?: string
          created_at?: string
          hole_number?: number
          id?: string
          lat?: number
          lng?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "green_pins_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "green_pins_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      group_join_requests: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by_user_id: string | null
          group_id: string
          id: string
          message: string | null
          status: Database["public"]["Enums"]["registration_request_status"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by_user_id?: string | null
          group_id: string
          id?: string
          message?: string | null
          status?: Database["public"]["Enums"]["registration_request_status"]
          user_id: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by_user_id?: string | null
          group_id?: string
          id?: string
          message?: string | null
          status?: Database["public"]["Enums"]["registration_request_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_join_requests_decided_by_user_id_fkey"
            columns: ["decided_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_join_requests_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_join_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      group_members: {
        Row: {
          group_id: string
          joined_at: string
          role: Database["public"]["Enums"]["group_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          joined_at?: string
          role?: Database["public"]["Enums"]["group_role"]
          user_id: string
        }
        Update: {
          group_id?: string
          joined_at?: string
          role?: Database["public"]["Enums"]["group_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      groups: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          member_cap: number | null
          name: string
          short_id: string
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          member_cap?: number | null
          name: string
          short_id?: string
          valid_until?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          member_cap?: number | null
          name?: string
          short_id?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "groups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      handicap_history: {
        Row: {
          hcp_index: number
          id: number
          recorded_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          hcp_index: number
          id?: never
          recorded_at?: string
          user_id: string
        }
        Update: {
          hcp_index?: number
          id?: never
          recorded_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "handicap_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      idea_submissions: {
        Row: {
          built_at: string | null
          created_at: string
          id: string
          status: string | null
          text: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          built_at?: string | null
          created_at?: string
          id?: string
          status?: string | null
          text: string
          user_id: string
        }
        Update: {
          built_at?: string | null
          created_at?: string
          id?: string
          status?: string | null
          text?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "idea_submissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      invitation_receipts: {
        Row: {
          created_at: string
          invitation_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          invitation_id: string
        }
        Update: {
          created_at?: string
          invitation_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitation_receipts_invitation_id_fkey"
            columns: ["invitation_id"]
            isOneToOne: true
            referencedRelation: "invitations"
            referencedColumns: ["id"]
          },
        ]
      }
      invitations: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          expires_at: string
          game_id: string | null
          id: string
          invited_by: string
          opened_at: string | null
          token: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          expires_at: string
          game_id?: string | null
          id?: string
          invited_by: string
          opened_at?: string | null
          token: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          game_id?: string | null
          id?: string
          invited_by?: string
          opened_at?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitations_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      kavalkade_shares: {
        Row: {
          card_kind: string
          created_at: string
          id: string
          user_id: string
          year: number
        }
        ComputedFields: never
        Insert: {
          card_kind: string
          created_at?: string
          id?: string
          user_id: string
          year: number
        }
        Update: {
          card_kind?: string
          created_at?: string
          id?: string
          user_id?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "kavalkade_shares_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      kavalkades: {
        Row: {
          facts: NonNullable<Json>
          generated_at: string
          id: string
          narrative: string | null
          user_id: string
          year: number
        }
        ComputedFields: never
        Insert: {
          facts: NonNullable<Json>
          generated_at?: string
          id?: string
          narrative?: string | null
          user_id: string
          year: number
        }
        Update: {
          facts?: NonNullable<Json>
          generated_at?: string
          id?: string
          narrative?: string | null
          user_id?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "kavalkades_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      knockout_balls: {
        Row: {
          ball_no: number
          game_id: string
          knockout_id: string
          places: string[] | null
          round_no: number
        }
        ComputedFields: never
        Insert: {
          ball_no: number
          game_id: string
          knockout_id: string
          places?: string[] | null
          round_no: number
        }
        Update: {
          ball_no?: number
          game_id?: string
          knockout_id?: string
          places?: string[] | null
          round_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "knockout_balls_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: true
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knockout_balls_knockout_id_fkey"
            columns: ["knockout_id"]
            isOneToOne: false
            referencedRelation: "knockouts"
            referencedColumns: ["id"]
          },
        ]
      }
      knockouts: {
        Row: {
          created_at: string
          created_by: string
          draw: string
          id: string
          name: string
          round2_for: string
          size: number
          tie: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          draw: string
          id: string
          name: string
          round2_for: string
          size: number
          tie: string
        }
        Update: {
          created_at?: string
          created_by?: string
          draw?: string
          id?: string
          name?: string
          round2_for?: string
          size?: number
          tie?: string
        }
        Relationships: [
          {
            foreignKeyName: "knockouts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      league_players: {
        Row: {
          accepted_at: string | null
          joined_at: string
          league_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          joined_at?: string
          league_id: string
          user_id: string
        }
        Update: {
          accepted_at?: string | null
          joined_at?: string
          league_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "league_players_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "league_players_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      league_rounds: {
        Row: {
          closes_at: string
          closing_reminder_sent_at: string | null
          course_id: string | null
          created_at: string
          id: string
          label: string
          league_id: string
          opening_notice_sent_at: string | null
          opens_at: string
          original_closes_at: string
          sequence: number
          sim_frozen_default: Json | null
          sim_settings: Json | null
          tee_box_id: string | null
          window_overridden_at: string | null
          window_overridden_by: string | null
        }
        ComputedFields: never
        Insert: {
          closes_at: string
          closing_reminder_sent_at?: string | null
          course_id?: string | null
          created_at?: string
          id?: string
          label: string
          league_id: string
          opening_notice_sent_at?: string | null
          opens_at: string
          original_closes_at: string
          sequence: number
          sim_frozen_default?: Json | null
          sim_settings?: Json | null
          tee_box_id?: string | null
          window_overridden_at?: string | null
          window_overridden_by?: string | null
        }
        Update: {
          closes_at?: string
          closing_reminder_sent_at?: string | null
          course_id?: string | null
          created_at?: string
          id?: string
          label?: string
          league_id?: string
          opening_notice_sent_at?: string | null
          opens_at?: string
          original_closes_at?: string
          sequence?: number
          sim_frozen_default?: Json | null
          sim_settings?: Json | null
          tee_box_id?: string | null
          window_overridden_at?: string | null
          window_overridden_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "league_rounds_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "league_rounds_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "league_rounds_tee_box_id_fkey"
            columns: ["tee_box_id"]
            isOneToOne: false
            referencedRelation: "tee_boxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "league_rounds_window_overridden_by_fkey"
            columns: ["window_overridden_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      league_survey_answers: {
        Row: {
          answers: NonNullable<Json>
          id: string
          league_id: string
        }
        ComputedFields: never
        Insert: {
          answers: NonNullable<Json>
          id?: string
          league_id: string
        }
        Update: {
          answers?: NonNullable<Json>
          id?: string
          league_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "league_survey_answers_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "league_surveys"
            referencedColumns: ["league_id"]
          },
        ]
      }
      league_survey_receipts: {
        Row: {
          league_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          league_id: string
          user_id: string
        }
        Update: {
          league_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "league_survey_receipts_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: false
            referencedRelation: "league_surveys"
            referencedColumns: ["league_id"]
          },
          {
            foreignKeyName: "league_survey_receipts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      league_surveys: {
        Row: {
          closes_at: string
          league_id: string
          opened_at: string
          question_set: string
          reminder_sent_at: string | null
          sending_since: string | null
        }
        ComputedFields: never
        Insert: {
          closes_at: string
          league_id: string
          opened_at?: string
          question_set: string
          reminder_sent_at?: string | null
          sending_since?: string | null
        }
        Update: {
          closes_at?: string
          league_id?: string
          opened_at?: string
          question_set?: string
          reminder_sent_at?: string | null
          sending_since?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "league_surveys_league_id_fkey"
            columns: ["league_id"]
            isOneToOne: true
            referencedRelation: "leagues"
            referencedColumns: ["id"]
          },
        ]
      }
      leagues: {
        Row: {
          best_n_count: number | null
          course_id: string | null
          course_scope: string
          created_at: string
          created_by: string
          finished_at: string | null
          format: string
          group_id: string | null
          hcp_allowance_pct: number
          hcp_max_strokes: number | null
          id: string
          is_simulator: boolean
          join_code: string | null
          missed_round_policy: string
          name: string
          penalty_fixed_over_par: number | null
          penalty_kind: string
          scoring: string
          season_end: string
          season_start: string
          sim_settings: Json | null
          spectate_token: string | null
          standings_model: string
          started_at: string | null
          status: string
          tee_box_id: string | null
        }
        ComputedFields: never
        Insert: {
          best_n_count?: number | null
          course_id?: string | null
          course_scope: string
          created_at?: string
          created_by: string
          finished_at?: string | null
          format?: string
          group_id?: string | null
          hcp_allowance_pct?: number
          hcp_max_strokes?: number | null
          id?: string
          is_simulator?: boolean
          join_code?: string | null
          missed_round_policy?: string
          name: string
          penalty_fixed_over_par?: number | null
          penalty_kind?: string
          scoring?: string
          season_end: string
          season_start: string
          sim_settings?: Json | null
          spectate_token?: string | null
          standings_model: string
          started_at?: string | null
          status?: string
          tee_box_id?: string | null
        }
        Update: {
          best_n_count?: number | null
          course_id?: string | null
          course_scope?: string
          created_at?: string
          created_by?: string
          finished_at?: string | null
          format?: string
          group_id?: string | null
          hcp_allowance_pct?: number
          hcp_max_strokes?: number | null
          id?: string
          is_simulator?: boolean
          join_code?: string | null
          missed_round_policy?: string
          name?: string
          penalty_fixed_over_par?: number | null
          penalty_kind?: string
          scoring?: string
          season_end?: string
          season_start?: string
          sim_settings?: Json | null
          spectate_token?: string | null
          standings_model?: string
          started_at?: string | null
          status?: string
          tee_box_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leagues_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leagues_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leagues_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leagues_tee_box_id_fkey"
            columns: ["tee_box_id"]
            isOneToOne: false
            referencedRelation: "tee_boxes"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          muted_groups: string[]
          quiet_hours: boolean
          share_rare_shots: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          muted_groups?: string[]
          quiet_hours?: boolean
          share_rare_shots?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          muted_groups?: string[]
          quiet_hours?: boolean
          share_rare_shots?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          archived_at: string | null
          created_at: string
          id: string
          kind: string
          payload: NonNullable<Json>
          read_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          created_at?: string
          id?: string
          kind: string
          payload?: NonNullable<Json>
          read_at?: string | null
          user_id: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          id?: string
          kind?: string
          payload?: NonNullable<Json>
          read_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      patsome_tee_starters: {
        Row: {
          game_id: string
          team_number: number
          tee_starter_user_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          game_id: string
          team_number: number
          tee_starter_user_id: string
          updated_at?: string
        }
        Update: {
          game_id?: string
          team_number?: number
          tee_starter_user_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "patsome_tee_starters_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "patsome_tee_starters_tee_starter_user_id_fkey"
            columns: ["tee_starter_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      product_update_digest_recipients: {
        Row: {
          digest_id: string
          sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          digest_id: string
          sent_at?: string
          user_id: string
        }
        Update: {
          digest_id?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_update_digest_recipients_digest_id_fkey"
            columns: ["digest_id"]
            isOneToOne: false
            referencedRelation: "product_update_digests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_update_digest_recipients_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      product_update_digests: {
        Row: {
          completed_at: string | null
          id: string
          period_end: string
          period_start: string
          recipient_count: number
          sent_at: string
          sent_by: string | null
          update_ids: string[]
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          id?: string
          period_end: string
          period_start: string
          recipient_count?: number
          sent_at?: string
          sent_by?: string | null
          update_ids: string[]
        }
        Update: {
          completed_at?: string | null
          id?: string
          period_end?: string
          period_start?: string
          recipient_count?: number
          sent_at?: string
          sent_by?: string | null
          update_ids?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "product_update_digests_sent_by_fkey"
            columns: ["sent_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      product_updates: {
        Row: {
          body: string
          created_at: string
          created_by: string
          cta_label: string | null
          id: string
          link: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by: string
          cta_label?: string | null
          id?: string
          link?: string | null
          title: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string
          cta_label?: string | null
          id?: string
          link?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_updates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          last_used_at: string | null
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          last_used_at?: string | null
          p256dh: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          last_used_at?: string | null
          p256dh?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      reactions: {
        Row: {
          created_at: string
          emoji: string
          game_id: string
          id: string
          target_user_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          game_id: string
          id?: string
          target_user_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          game_id?: string
          id?: string
          target_user_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reactions_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reactions_target_user_id_fkey"
            columns: ["target_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      scores: {
        Row: {
          client_updated_at: string
          entered_by: string
          game_id: string
          hole_number: number
          id: string
          putts: number | null
          scoring_link_id: string | null
          strokes: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          client_updated_at: string
          entered_by: string
          game_id: string
          hole_number: number
          id?: string
          putts?: number | null
          scoring_link_id?: string | null
          strokes?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          client_updated_at?: string
          entered_by?: string
          game_id?: string
          hole_number?: number
          id?: string
          putts?: number | null
          scoring_link_id?: string | null
          strokes?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scores_entered_by_fkey"
            columns: ["entered_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scores_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scores_scoring_link_id_fkey"
            columns: ["scoring_link_id"]
            isOneToOne: false
            referencedRelation: "scoring_links"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scores_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      scoring_links: {
        Row: {
          created_at: string
          game_id: string
          id: string
          link_key: string
          revoked_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          game_id: string
          id?: string
          link_key: string
          revoked_at?: string | null
        }
        Update: {
          created_at?: string
          game_id?: string
          id?: string
          link_key?: string
          revoked_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "scoring_links_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      team_tee_shots: {
        Row: {
          client_updated_at: string
          entered_by: string
          game_id: string
          hole_number: number
          team_number: number
          tee_shot_by: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_updated_at: string
          entered_by: string
          game_id: string
          hole_number: number
          team_number: number
          tee_shot_by?: string | null
          updated_at?: string
        }
        Update: {
          client_updated_at?: string
          entered_by?: string
          game_id?: string
          hole_number?: number
          team_number?: number
          tee_shot_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_tee_shots_entered_by_fkey"
            columns: ["entered_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_tee_shots_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_tee_shots_tee_shot_by_fkey"
            columns: ["tee_shot_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      tee_boxes: {
        Row: {
          archived_at: string | null
          color: string | null
          course_id: string
          course_rating_juniors: number | null
          course_rating_ladies: number | null
          course_rating_mens: number | null
          id: string
          length_meters: number | null
          name: string
          par_total_juniors: number | null
          par_total_ladies: number | null
          par_total_mens: number | null
          proposed_at: string | null
          proposed_by: string | null
          slope_juniors: number | null
          slope_ladies: number | null
          slope_mens: number | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          color?: string | null
          course_id: string
          course_rating_juniors?: number | null
          course_rating_ladies?: number | null
          course_rating_mens?: number | null
          id?: string
          length_meters?: number | null
          name: string
          par_total_juniors?: number | null
          par_total_ladies?: number | null
          par_total_mens?: number | null
          proposed_at?: string | null
          proposed_by?: string | null
          slope_juniors?: number | null
          slope_ladies?: number | null
          slope_mens?: number | null
        }
        Update: {
          archived_at?: string | null
          color?: string | null
          course_id?: string
          course_rating_juniors?: number | null
          course_rating_ladies?: number | null
          course_rating_mens?: number | null
          id?: string
          length_meters?: number | null
          name?: string
          par_total_juniors?: number | null
          par_total_ladies?: number | null
          par_total_mens?: number | null
          proposed_at?: string | null
          proposed_by?: string | null
          slope_juniors?: number | null
          slope_ladies?: number | null
          slope_mens?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "tee_boxes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tee_boxes_proposed_by_fkey"
            columns: ["proposed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      terms_acceptances: {
        Row: {
          accepted_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          user_id: string
          version: number
        }
        Update: {
          accepted_at?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "terms_acceptances_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_participants: {
        Row: {
          created_at: string
          group_number: number | null
          is_captain: boolean
          team_number: number | null
          tournament_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_number?: number | null
          is_captain?: boolean
          team_number?: number | null
          tournament_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          group_number?: number | null
          is_captain?: boolean
          team_number?: number | null
          tournament_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tournament_participants_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournament_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_plans: {
        Row: {
          best_ball_allowance_pct: number | null
          course_id: string | null
          created_at: string
          custom_sessions: Json | null
          id: string
          preset_id: string
          scheduled_tee_off_at: string | null
          strategy: string
          tee_box_id: string | null
          tournament_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          best_ball_allowance_pct?: number | null
          course_id?: string | null
          created_at?: string
          custom_sessions?: Json | null
          id?: string
          preset_id?: string
          scheduled_tee_off_at?: string | null
          strategy?: string
          tee_box_id?: string | null
          tournament_id: string
          updated_at?: string
        }
        Update: {
          best_ball_allowance_pct?: number | null
          course_id?: string | null
          created_at?: string
          custom_sessions?: Json | null
          id?: string
          preset_id?: string
          scheduled_tee_off_at?: string | null
          strategy?: string
          tee_box_id?: string | null
          tournament_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tournament_plans_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournament_plans_tee_box_id_fkey"
            columns: ["tee_box_id"]
            isOneToOne: false
            referencedRelation: "tee_boxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournament_plans_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: true
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_side_awards: {
        Row: {
          created_at: string
          gir_max_per_team: number | null
          gir_team1_count: number | null
          gir_team2_count: number | null
          hole_number: number
          id: string
          kind: string
          no_winner: boolean
          points: number
          slot: number
          tournament_id: string
          winner_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          gir_max_per_team?: number | null
          gir_team1_count?: number | null
          gir_team2_count?: number | null
          hole_number: number
          id?: string
          kind: string
          no_winner?: boolean
          points: number
          slot?: number
          tournament_id: string
          winner_user_id?: string | null
        }
        Update: {
          created_at?: string
          gir_max_per_team?: number | null
          gir_team1_count?: number | null
          gir_team2_count?: number | null
          hole_number?: number
          id?: string
          kind?: string
          no_winner?: boolean
          points?: number
          slot?: number
          tournament_id?: string
          winner_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tournament_side_awards_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournament_side_awards_winner_user_id_fkey"
            columns: ["winner_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      tournaments: {
        Row: {
          chapman_allowance_pct: number
          created_at: string
          created_by: string
          finished_at: string | null
          fourball_allowance_pct: number
          foursomes_allowance_pct: number
          greensome_allowance_pct: number
          group_id: string | null
          gruesome_allowance_pct: number
          id: string
          name: string
          planned_match_count: number | null
          points_to_win: number | null
          short_id: string
          started_at: string | null
          status: string
          team_1_name: string
          team_2_name: string
          tie_points: number
          win_points: number
          winner_team: number | null
        }
        ComputedFields: never
        Insert: {
          chapman_allowance_pct?: number
          created_at?: string
          created_by: string
          finished_at?: string | null
          fourball_allowance_pct?: number
          foursomes_allowance_pct?: number
          greensome_allowance_pct?: number
          group_id?: string | null
          gruesome_allowance_pct?: number
          id?: string
          name: string
          planned_match_count?: number | null
          points_to_win?: number | null
          short_id?: string
          started_at?: string | null
          status?: string
          team_1_name: string
          team_2_name: string
          tie_points?: number
          win_points?: number
          winner_team?: number | null
        }
        Update: {
          chapman_allowance_pct?: number
          created_at?: string
          created_by?: string
          finished_at?: string | null
          fourball_allowance_pct?: number
          foursomes_allowance_pct?: number
          greensome_allowance_pct?: number
          group_id?: string | null
          gruesome_allowance_pct?: number
          id?: string
          name?: string
          planned_match_count?: number | null
          points_to_win?: number | null
          short_id?: string
          started_at?: string | null
          status?: string
          team_1_name?: string
          team_2_name?: string
          tie_points?: number
          win_points?: number
          winner_team?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "tournaments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournaments_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          created_at: string
          deleted_at: string | null
          email: string
          friend_code: string
          gender: Database["public"]["Enums"]["user_gender"] | null
          guest_created_by: string | null
          handicap_updated_at: string
          hcp_index: number
          id: string
          is_admin: boolean
          is_guest: boolean
          last_seen_at: string | null
          level: Database["public"]["Enums"]["player_level"]
          locale: string | null
          name: string | null
          nickname: string | null
          product_updates_unsubscribed_at: string | null
          profile_completed_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          email: string
          friend_code?: string
          gender?: Database["public"]["Enums"]["user_gender"] | null
          guest_created_by?: string | null
          handicap_updated_at?: string
          hcp_index?: number
          id: string
          is_admin?: boolean
          is_guest?: boolean
          last_seen_at?: string | null
          level?: Database["public"]["Enums"]["player_level"]
          locale?: string | null
          name?: string | null
          nickname?: string | null
          product_updates_unsubscribed_at?: string | null
          profile_completed_at?: string | null
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          email?: string
          friend_code?: string
          gender?: Database["public"]["Enums"]["user_gender"] | null
          guest_created_by?: string | null
          handicap_updated_at?: string
          hcp_index?: number
          id?: string
          is_admin?: boolean
          is_guest?: boolean
          last_seen_at?: string | null
          level?: Database["public"]["Enums"]["player_level"]
          locale?: string | null
          name?: string | null
          nickname?: string | null
          product_updates_unsubscribed_at?: string | null
          profile_completed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "users_guest_created_by_fkey"
            columns: ["guest_created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      wolf_hole_choices: {
        Row: {
          choice: string
          created_at: string
          entered_by: string
          game_id: string
          hole_number: number
          partner_user_id: string | null
          updated_at: string
          wolf_user_id: string
        }
        ComputedFields: never
        Insert: {
          choice: string
          created_at?: string
          entered_by: string
          game_id: string
          hole_number: number
          partner_user_id?: string | null
          updated_at?: string
          wolf_user_id: string
        }
        Update: {
          choice?: string
          created_at?: string
          entered_by?: string
          game_id?: string
          hole_number?: number
          partner_user_id?: string | null
          updated_at?: string
          wolf_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wolf_hole_choices_entered_by_fkey"
            columns: ["entered_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wolf_hole_choices_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wolf_hole_choices_partner_user_id_fkey"
            columns: ["partner_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wolf_hole_choices_wolf_user_id_fkey"
            columns: ["wolf_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_club_invitations: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      add_club_member_by_email: {
        Args: { p_email: string; p_group_id: string }
        Returns: string
      }
      admin_create_club: {
        Args: {
          p_member_cap: number
          p_name: string
          p_owner_email: string
          p_valid_until: string
        }
        Returns: string
      }
      admin_key_metrics: { Args: Record<PropertyKey, never>; Returns: Json }
      anonymize_user: { Args: { p_user_id: string }; Returns: undefined }
      approve_course_proposal: {
        Args: {
          p_proposal_id: string
          p_tee_archive: Json
          p_tee_hard_delete: Json
        }
        Returns: string
      }
      award_knockout_match: {
        Args: { p_game_id: string; p_match: string; p_seat: number }
        Returns: Json
      }
      bbb_max_players: { Args: Record<PropertyKey, never>; Returns: number }
      befriend_inviter: { Args: { p_inviter: string }; Returns: string }
      can_edit_course_directly: {
        Args: { p_course_id: string }
        Returns: boolean
      }
      can_enter_strokes_for: {
        Args: { p_game_id: string; p_other_user: string }
        Returns: boolean
      }
      can_keep_round_card: {
        Args: { p_game_id: string; p_player: string }
        Returns: boolean
      }
      can_manage_tournament: {
        Args: { p_tournament_id: string }
        Returns: boolean
      }
      can_react_in_game: { Args: { p_game_id: string }; Returns: boolean }
      can_score_for: {
        Args: { p_game_id: string; p_other_user: string }
        Returns: boolean
      }
      can_see_proposed_tee: { Args: { p_tee_id: string }; Returns: boolean }
      can_view_knockout: { Args: { p_knockout_id: string }; Returns: boolean }
      can_view_league: { Args: { p_league_id: string }; Returns: boolean }
      can_view_tournament: {
        Args: { p_tournament_id: string }
        Returns: boolean
      }
      claim_apns_token: {
        Args: { p_token: string; p_user_agent: string }
        Returns: undefined
      }
      claim_fcm_token: {
        Args: { p_token: string; p_user_agent: string }
        Returns: undefined
      }
      claim_open_registration_seat: {
        Args: {
          p_accepted_at: string
          p_cap?: number
          p_game_id: string
          p_max_teams: number
          p_new_team_size?: number
          p_seat_team_size: number
          p_signup_source?: string
          p_tee_gender?: Database["public"]["Enums"]["player_tee_gender"]
          p_user_id: string
        }
        Returns: Json
      }
      claim_push_subscription: {
        Args: {
          p_auth: string
          p_endpoint: string
          p_p256dh: string
          p_user_agent: string
        }
        Returns: undefined
      }
      connect_via_friend_code: { Args: { p_code: string }; Returns: Json }
      consume_admin_rate_limit: {
        Args: { p_bucket: string; p_max: number; p_window_seconds: number }
        Returns: boolean
      }
      contains_blocked_word: { Args: { p_text: string }; Returns: boolean }
      course_match_key: { Args: { input: string }; Returns: string }
      create_course_with_layout: {
        Args: {
          p_holes: Json
          p_name: string
          p_nine_holes?: boolean
          p_tees: Json
        }
        Returns: string
      }
      create_scoring_link: {
        Args: {
          p_game_id: string
          p_link_key: string
          p_replace: boolean
          p_tournament_id: string
        }
        Returns: {
          active_key: string
          active_since: string
          is_new: boolean
          outcome: string
        }[]
      }
      decide_join_request: {
        Args: { p_approve: boolean; p_request_id: string }
        Returns: string
      }
      edit_product_update: {
        Args: {
          p_body: string
          p_cta_label: string
          p_id: string
          p_link: string
          p_title: string
        }
        Returns: number
      }
      email_is_in_auth_users: {
        Args: { email_to_check: string }
        Returns: boolean
      }
      email_is_invited: { Args: { check_email: string }; Returns: boolean }
      email_is_registered: { Args: { p_email: string }; Returns: boolean }
      find_scoring_link: {
        Args: { p_link_key: string }
        Returns: {
          game_id: string
          link_id: string
        }[]
      }
      fix_course: { Args: { p_course_id: string }; Returns: string }
      foreign_guest_ids: {
        Args: { p_actor: string; p_ids: string[] }
        Returns: string[]
      }
      friend_request_by_email: {
        Args: {
          p_email: string
          p_expires_at: string
          p_requester: string
          p_token: string
        }
        Returns: Json
      }
      game_in_bundle: { Args: { p_game_id: string }; Returns: boolean }
      generate_friend_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      generate_game_short_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      generate_group_short_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      generate_tournament_short_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      guest_usable_by: {
        Args: { p_actor: string; p_guest: string }
        Returns: boolean
      }
      incomplete_profile_ids: {
        Args: { p_user_ids: string[] }
        Returns: {
          id: string
        }[]
      }
      incomplete_profiles_for_ids: {
        Args: { p_user_ids: string[] }
        Returns: {
          email: string
          id: string
        }[]
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_blocked_between: {
        Args: { p_a: string; p_b: string }
        Returns: boolean
      }
      is_game_creator_or_admin: {
        Args: { p_game_id: string }
        Returns: boolean
      }
      is_group_admin: { Args: { p_group_id: string }; Returns: boolean }
      is_group_member: { Args: { p_group_id: string }; Returns: boolean }
      is_group_owner: { Args: { p_group_id: string }; Returns: boolean }
      is_in_game: { Args: { p_game_id: string }; Returns: boolean }
      is_invite_eligible: {
        Args: { p_creator: string; p_group_id: string; p_recipient: string }
        Returns: boolean
      }
      is_league_participant: { Args: { p_league_id: string }; Returns: boolean }
      is_participant_of_finished_tournament: {
        Args: { p_game_id: string }
        Returns: boolean
      }
      is_player_in_own_game: { Args: { p_user_id: string }; Returns: boolean }
      is_player_on_managed_round_card: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      is_side_contest_hole: {
        Args: { p_category: string; p_game_id: string; p_hole_number: number }
        Returns: boolean
      }
      is_sole_club_owner: { Args: { p_user_id: string }; Returns: boolean }
      is_time_zone: { Args: { p: string }; Returns: boolean }
      is_tournament_participant: {
        Args: { p_tournament_id: string }
        Returns: boolean
      }
      join_club_league: { Args: { p_league_id: string }; Returns: string }
      league_group_id: { Args: { p_league_id: string }; Returns: string }
      leave_club_league: { Args: { p_league_id: string }; Returns: string }
      link_knockout_round: {
        Args: {
          p_game_ids: string[]
          p_knockout?: Json
          p_knockout_id: string
          p_previous?: Json
          p_round_no: number
        }
        Returns: number
      }
      manages_round_card: { Args: { p_game_id: string }; Returns: boolean }
      mark_email_receipt_accepted: {
        Args: { p_recipient: string; p_sender: string }
        Returns: undefined
      }
      mention_in_prose: {
        Args: { p_text: string; p_tokens: string[] }
        Returns: boolean
      }
      mention_is_person: {
        Args: { p_forms: string[]; p_full: string; p_value: string }
        Returns: boolean
      }
      mention_norm: { Args: { p_text: string }; Returns: string }
      promote_waitlist_seat: {
        Args: {
          p_cap: number
          p_game_id: string
          p_request_id: string
          p_seat_team_size: number
          p_tee_gender?: Database["public"]["Enums"]["player_tee_gender"]
        }
        Returns: Json
      }
      propose_course_change: {
        Args: { p_course_id: string; p_payload: Json }
        Returns: Json
      }
      purge_admin_action_rate_limit: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      record_gir_claims: {
        Args: {
          p_game_id: string
          p_hit: boolean
          p_hole_number: number
          p_user_ids: string[]
        }
        Returns: string
      }
      record_side_claim: {
        Args: {
          p_category: string
          p_distance_m: number
          p_game_id: string
          p_hole_number: number
          p_winner_user_id: string
        }
        Returns: string
      }
      registration_seats_held: {
        Args: { p_game_ids: string[]; p_seat_team_sizes: number[] }
        Returns: {
          game_id: string
          seats: number
        }[]
      }
      registration_waitlist: {
        Args: { p_game_ids: string[] }
        Returns: {
          game_id: string
          place: number
          request_id: string
          user_id: string
        }[]
      }
      reject_course_proposal: {
        Args: { p_proposal_id: string }
        Returns: string
      }
      remove_friend: { Args: { p_other: string }; Returns: string }
      respond_friend_request: {
        Args: { p_accept: boolean; p_request_id: string }
        Returns: string
      }
      roster_candidates: {
        Args: { p_game_id?: string }
        Returns: {
          gender: Database["public"]["Enums"]["user_gender"]
          hcp_index: number
          id: string
          level: Database["public"]["Enums"]["player_level"]
          name: string
          nickname: string
          profile_completed_at: string
        }[]
      }
      same_flight_or_solo: {
        Args: { p_game_id: string; p_other_user: string }
        Returns: boolean
      }
      save_cup_groups: {
        Args: {
          p_group_numbers: number[]
          p_tournament_id: string
          p_user_ids: string[]
        }
        Returns: number
      }
      save_scoring_link_strokes: {
        Args: { p_link_key: string; p_strokes: Json }
        Returns: {
          hole: number
          outcome: string
          player_id: string
        }[]
      }
      scrub_user_mentions: {
        Args: {
          p_email: string
          p_name: string
          p_nickname: string
          p_user_id: string
        }
        Returns: undefined
      }
      send_friend_request: { Args: { p_addressee: string }; Returns: string }
      set_club_member_role: {
        Args: {
          p_group_id: string
          p_role: Database["public"]["Enums"]["group_role"]
          p_user_id: string
        }
        Returns: string
      }
      set_game_team_name: {
        Args: { p_game_id: string; p_name: string; p_team_number: number }
        Returns: number
      }
      set_team_tee_shot_if_newer: {
        Args: {
          p_client_updated_at: string
          p_game_id: string
          p_hole_number: number
          p_team_number: number
          p_tee_shot_by: string
        }
        Returns: {
          client_updated_at: string
          entered_by: string
          game_id: string
          hole_number: number
          team_number: number
          tee_shot_by: string
          updated_at: string
          was_applied: boolean
        }[]
      }
      set_tee_starter_if_unset: {
        Args: {
          p_game_id: string
          p_team_number: number
          p_tee_starter: string
        }
        Returns: {
          tee_starter: string
          was_applied: boolean
        }[]
      }
      side_claim_flight_key: { Args: { p_game_id: string }; Returns: number }
      side_claims_for_finish: {
        Args: { p_game_id: string }
        Returns: {
          category: string
          distance_m: number
          flight_number: number
          hole_number: number
          updated_at: string
          winner_name: string
          winner_nickname: string
          winner_user_id: string
        }[]
      }
      sim_settings_valid: { Args: { s: Json }; Returns: boolean }
      similar_courses: {
        Args: { p_query: string }
        Returns: {
          hole_count: number
          id: string
          name: string
          par: number
          round_count: number
          slug: string
          tee_count: number
        }[]
      }
      slugify_course_name: { Args: { input: string }; Returns: string }
      submit_league_survey: {
        Args: { p_answers: Json; p_league_id: string; p_user_id: string }
        Returns: string
      }
      team_has_delivered: {
        Args: { p_game_id: string; p_hole: number; p_player: string }
        Returns: boolean
      }
      team_shares_ball_on_hole: {
        Args: { p_hole: number; p_mode: string; p_mode_config: Json }
        Returns: boolean
      }
      team_tee_shot_shortfall: {
        Args: {
          p_extra_member?: string
          p_game_id: string
          p_team_number: number
        }
        Returns: number
      }
      tee_off_local: {
        Args: {
          g: Omit<
            Database["public"]["Tables"]["games"]["Row"],
            Database["public"]["Tables"]["games"]["ComputedFields"]
          >
        }
        Returns: string
      }
      transfer_team_captaincy: {
        Args: {
          p_actor_user_id: string
          p_game_id: string
          p_new_captain_request_id: string
        }
        Returns: Json
      }
      update_course_with_layout: {
        Args: {
          p_course_id: string
          p_holes: Json
          p_name: string
          p_nine_holes?: boolean
          p_tee_archive: Json
          p_tee_hard_delete: Json
          p_tee_inserts: Json
          p_tee_updates: Json
          p_updated_by: string
        }
        Returns: undefined
      }
      upsert_score_if_newer: {
        Args: {
          p_client_updated_at: string
          p_entered_by: string
          p_game_id: string
          p_hole_number: number
          p_putts?: number
          p_strokes: number
          p_user_id: string
        }
        Returns: {
          client_updated_at: string
          entered_by: string
          game_id: string
          hole_number: number
          putts: number
          strokes: number
          updated_at: string
          user_id: string
          was_applied: boolean
        }[]
      }
      wolf_rotation_slot: {
        Args: { p_hole: number; p_players: number; p_rule: string }
        Returns: number
      }
    }
    Enums: {
      game_status: "draft" | "scheduled" | "active" | "finished"
      group_role: "owner" | "admin" | "member"
      player_level: "junior" | "normal" | "senior"
      player_tee_gender: "mens" | "ladies" | "juniors"
      registration_mode: "invite_only" | "manual_approval" | "open"
      registration_request_status:
        | "pending"
        | "approved"
        | "rejected"
        | "withdrawn"
      registration_type: "solo" | "team" | "both"
      user_gender: "mens" | "ladies"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      game_status: ["draft", "scheduled", "active", "finished"],
      group_role: ["owner", "admin", "member"],
      player_level: ["junior", "normal", "senior"],
      player_tee_gender: ["mens", "ladies", "juniors"],
      registration_mode: ["invite_only", "manual_approval", "open"],
      registration_request_status: [
        "pending",
        "approved",
        "rejected",
        "withdrawn",
      ],
      registration_type: ["solo", "team", "both"],
      user_gender: ["mens", "ladies"],
    },
  },
} as const

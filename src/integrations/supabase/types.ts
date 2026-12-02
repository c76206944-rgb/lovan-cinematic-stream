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
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      catalog_badge_positions: {
        Row: {
          size_scale: number
          title_id: string
          updated_at: string
          x_percent: number
          y_percent: number
        }
        ComputedFields: never
        Insert: {
          size_scale?: number
          title_id: string
          updated_at?: string
          x_percent?: number
          y_percent?: number
        }
        Update: {
          size_scale?: number
          title_id?: string
          updated_at?: string
          x_percent?: number
          y_percent?: number
        }
        Relationships: [
          {
            foreignKeyName: "catalog_badge_positions_title_id_fkey"
            columns: ["title_id"]
            isOneToOne: true
            referencedRelation: "catalog_titles"
            referencedColumns: ["id"]
          },
        ]
      }
      catalog_titles: {
        Row: {
          ad_cues: string
          ad_enabled: boolean
          ad_notes: string
          ad_placements: string[]
          archived: boolean
          cast_members: string[]
          country: string
          created_at: string
          created_by: string | null
          director: string
          episode: number | null
          episode_title: string
          genres: string[]
          id: string
          imdb_id: string | null
          kind: string
          language: string
          maturity: string
          name: string
          offline_allowed: boolean
          poster_height: number | null
          poster_url: string | null
          poster_width: number | null
          premium: boolean
          published: boolean
          runtime: string
          season: number | null
          series_name: string
          stream_status: string
          subtitles: NonNullable<Json>
          synopsis: string
          tmdb_id: number | null
          trailer_url: string | null
          translated_for_uganda: boolean
          updated_at: string
          upload_key: string | null
          video_bytes: number | null
          video_path: string | null
          year: number
        }
        ComputedFields: never
        Insert: {
          ad_cues?: string
          ad_enabled?: boolean
          ad_notes?: string
          ad_placements?: string[]
          archived?: boolean
          cast_members?: string[]
          country?: string
          created_at?: string
          created_by?: string | null
          director?: string
          episode?: number | null
          episode_title?: string
          genres?: string[]
          id?: string
          imdb_id?: string | null
          kind?: string
          language?: string
          maturity?: string
          name: string
          offline_allowed?: boolean
          poster_height?: number | null
          poster_url?: string | null
          poster_width?: number | null
          premium?: boolean
          published?: boolean
          runtime?: string
          season?: number | null
          series_name?: string
          stream_status?: string
          subtitles?: NonNullable<Json>
          synopsis?: string
          tmdb_id?: number | null
          trailer_url?: string | null
          translated_for_uganda?: boolean
          updated_at?: string
          upload_key?: string | null
          video_bytes?: number | null
          video_path?: string | null
          year?: number
        }
        Update: {
          ad_cues?: string
          ad_enabled?: boolean
          ad_notes?: string
          ad_placements?: string[]
          archived?: boolean
          cast_members?: string[]
          country?: string
          created_at?: string
          created_by?: string | null
          director?: string
          episode?: number | null
          episode_title?: string
          genres?: string[]
          id?: string
          imdb_id?: string | null
          kind?: string
          language?: string
          maturity?: string
          name?: string
          offline_allowed?: boolean
          poster_height?: number | null
          poster_url?: string | null
          poster_width?: number | null
          premium?: boolean
          published?: boolean
          runtime?: string
          season?: number | null
          series_name?: string
          stream_status?: string
          subtitles?: NonNullable<Json>
          synopsis?: string
          tmdb_id?: number | null
          trailer_url?: string | null
          translated_for_uganda?: boolean
          updated_at?: string
          upload_key?: string | null
          video_bytes?: number | null
          video_path?: string | null
          year?: number
        }
        Relationships: []
      }
      collections: {
        Row: {
          created_at: string
          id: string
          label: string
          placement: string
          position: number
          published: boolean
          title_ids: string[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          label: string
          placement?: string
          position?: number
          published?: boolean
          title_ids?: string[]
        }
        Update: {
          created_at?: string
          id?: string
          label?: string
          placement?: string
          position?: number
          published?: boolean
          title_ids?: string[]
        }
        Relationships: []
      }
      profiles: {
        Row: {
          ai_language: string
          country_code: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ai_language?: string
          country_code?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          ai_language?: string
          country_code?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      removal_requests: {
        Row: {
          accurate: boolean
          created_at: string
          email: string
          full_name: string
          good_faith: boolean
          id: string
          organisation: string
          proof: string
          reason: string
          relationship: string
          signature: string
          status: string
          title_name: string
          title_url: string
        }
        ComputedFields: never
        Insert: {
          accurate: boolean
          created_at?: string
          email: string
          full_name: string
          good_faith: boolean
          id?: string
          organisation?: string
          proof: string
          reason: string
          relationship: string
          signature: string
          status?: string
          title_name: string
          title_url?: string
        }
        Update: {
          accurate?: boolean
          created_at?: string
          email?: string
          full_name?: string
          good_faith?: boolean
          id?: string
          organisation?: string
          proof?: string
          reason?: string
          relationship?: string
          signature?: string
          status?: string
          title_name?: string
          title_url?: string
        }
        Relationships: []
      }
      site_announcements: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
        }
        Relationships: []
      }
      title_comments: {
        Row: {
          author_name: string
          body: string
          created_at: string
          id: string
          title_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          author_name?: string
          body: string
          created_at?: string
          id?: string
          title_id: string
          user_id: string
        }
        Update: {
          author_name?: string
          body?: string
          created_at?: string
          id?: string
          title_id?: string
          user_id?: string
        }
        Relationships: []
      }
      title_ratings: {
        Row: {
          score: number
          title_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          score: number
          title_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          score?: number
          title_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "title_ratings_title_id_fkey"
            columns: ["title_id"]
            isOneToOne: false
            referencedRelation: "catalog_titles"
            referencedColumns: ["id"]
          },
        ]
      }
      title_requests: {
        Row: {
          created_at: string
          id: string
          kind: string
          notes: string
          status: string
          title_name: string
          user_id: string
          year: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          notes?: string
          status?: string
          title_name: string
          user_id: string
          year?: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          notes?: string
          status?: string
          title_name?: string
          user_id?: string
          year?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      watch_progress: {
        Row: {
          duration_seconds: number
          position_seconds: number
          title_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          duration_seconds?: number
          position_seconds?: number
          title_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          duration_seconds?: number
          position_seconds?: number
          title_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "watch_progress_title_id_fkey"
            columns: ["title_id"]
            isOneToOne: false
            referencedRelation: "catalog_titles"
            referencedColumns: ["id"]
          },
        ]
      }
      watchlist: {
        Row: {
          created_at: string
          title_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          title_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          title_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "watchlist_title_id_fkey"
            columns: ["title_id"]
            isOneToOne: false
            referencedRelation: "catalog_titles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_storage_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          bytes: number
          files: number
          folder: string
        }[]
      }
      claim_owner_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_staff: { Args: { _user_id: string }; Returns: boolean }
      rating_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          average: number
          title_id: string
          votes: number
        }[]
      }
    }
    Enums: {
      app_role: "super_admin" | "content_admin" | "ad_manager" | "support_admin"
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
      app_role: ["super_admin", "content_admin", "ad_manager", "support_admin"],
    },
  },
} as const

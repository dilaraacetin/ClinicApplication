
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "appointments": {
                  Row: {
                    "cancelled_reason": string | null,"clinic_id": string,"created_at": string,"created_by": string | null,"ends_at": string,"id": string,"patient_id": string,"recurrence_group_id": string | null,"room_id": string,"starts_at": string,"status": string,"therapist_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_reason"?: string | null,"clinic_id": string,"created_at"?: string,"created_by"?: string | null,"ends_at": string,"id"?: string,"patient_id": string,"recurrence_group_id"?: string | null,"room_id": string,"starts_at": string,"status"?: string,"therapist_id": string,"updated_at"?: string
                  }
                  Update: {
                    "cancelled_reason"?: string | null,"clinic_id"?: string,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string,"id"?: string,"patient_id"?: string,"recurrence_group_id"?: string | null,"room_id"?: string,"starts_at"?: string,"status"?: string,"therapist_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "appointments_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_patient_id_fkey"
      columns: ["patient_id"]
isOneToOne: false
      referencedRelation: "patient_balances"
      referencedColumns: ["patient_id"]
    },{
      foreignKeyName: "appointments_patient_id_fkey"
      columns: ["patient_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "room_labels"
      referencedColumns: ["room_id"]
    },{
      foreignKeyName: "appointments_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_therapist_id_fkey"
      columns: ["therapist_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"at": string,"clinic_id": string,"entity": string,"entity_id": string | null,"id": number,"meta": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"at"?: string,"clinic_id": string,"entity": string,"entity_id"?: string | null,"id"?: never,"meta"?: Json | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"at"?: string,"clinic_id"?: string,"entity"?: string,"entity_id"?: string | null,"id"?: never,"meta"?: Json | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_logs_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    }
                  ]
                },"clinic_sms_settings": {
                  Row: {
                    "clinic_id": string,"password_secret_id": string,"provider": string,"sender": string,"updated_at": string,"updated_by": string | null,"username": string
                  }
                  ComputedFields: never
                  Insert: {
                    "clinic_id": string,"password_secret_id": string,"provider": string,"sender": string,"updated_at"?: string,"updated_by"?: string | null,"username": string
                  }
                  Update: {
                    "clinic_id"?: string,"password_secret_id"?: string,"provider"?: string,"sender"?: string,"updated_at"?: string,"updated_by"?: string | null,"username"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "clinic_sms_settings_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: true
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "clinic_sms_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"clinics": {
                  Row: {
                    "address": string | null,"created_at": string,"id": string,"name": string,"phone": string | null,"sms_daily_limit": number,"sms_monthly_limit": number,"timezone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"created_at"?: string,"id"?: string,"name": string,"phone"?: string | null,"sms_daily_limit"?: number,"sms_monthly_limit"?: number,"timezone"?: string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"phone"?: string | null,"sms_daily_limit"?: number,"sms_monthly_limit"?: number,"timezone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"device_tokens": {
                  Row: {
                    "created_at": string,"expo_push_token": string,"id": string,"last_seen_at": string,"platform": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expo_push_token": string,"id"?: string,"last_seen_at"?: string,"platform": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"expo_push_token"?: string,"id"?: string,"last_seen_at"?: string,"platform"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"floors": {
                  Row: {
                    "clinic_id": string,"created_at": string,"id": string,"name": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "clinic_id": string,"created_at"?: string,"id"?: string,"name": string,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "clinic_id"?: string,"created_at"?: string,"id"?: string,"name"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "floors_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    }
                  ]
                },"note_amendments": {
                  Row: {
                    "author_id": string,"clinic_id": string,"content": string,"created_at": string,"id": string,"session_note_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"clinic_id": string,"content": string,"created_at"?: string,"id"?: string,"session_note_id": string
                  }
                  Update: {
                    "author_id"?: string,"clinic_id"?: string,"content"?: string,"created_at"?: string,"id"?: string,"session_note_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "note_amendments_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "note_amendments_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "note_amendments_session_note_id_fkey"
      columns: ["session_note_id"]
isOneToOne: false
      referencedRelation: "session_notes"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_preferences": {
                  Row: {
                    "enabled": boolean,"profile_id": string,"type": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "enabled"?: boolean,"profile_id": string,"type": string,"updated_at"?: string
                  }
                  Update: {
                    "enabled"?: boolean,"profile_id"?: string,"type"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_preferences_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notification_preferences_type_fkey"
      columns: ["type"]
isOneToOne: false
      referencedRelation: "notification_types"
      referencedColumns: ["type"]
    }
                  ]
                },"notification_types": {
                  Row: {
                    "audience": string,"description": string,"label": string,"push_body": string,"push_title": string,"sort_order": number,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "audience": string,"description": string,"label": string,"push_body": string,"push_title"?: string,"sort_order": number,"type": string
                  }
                  Update: {
                    "audience"?: string,"description"?: string,"label"?: string,"push_body"?: string,"push_title"?: string,"sort_order"?: number,"type"?: string
                  }
                  Relationships: [
                    
                  ]
                },"notifications": {
                  Row: {
                    "body": string,"claimed_at": string | null,"clinic_id": string,"created_at": string,"dedupe_key": string | null,"deep_link": string | null,"id": string,"pushed_at": string | null,"read_at": string | null,"recipient_id": string,"title": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"claimed_at"?: string | null,"clinic_id": string,"created_at"?: string,"dedupe_key"?: string | null,"deep_link"?: string | null,"id"?: string,"pushed_at"?: string | null,"read_at"?: string | null,"recipient_id": string,"title": string,"type": string
                  }
                  Update: {
                    "body"?: string,"claimed_at"?: string | null,"clinic_id"?: string,"created_at"?: string,"dedupe_key"?: string | null,"deep_link"?: string | null,"id"?: string,"pushed_at"?: string | null,"read_at"?: string | null,"recipient_id"?: string,"title"?: string,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_recipient_id_fkey"
      columns: ["recipient_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_type_fkey"
      columns: ["type"]
isOneToOne: false
      referencedRelation: "notification_types"
      referencedColumns: ["type"]
    }
                  ]
                },"overtime_records": {
                  Row: {
                    "approved_at": string | null,"approved_by": string | null,"clinic_id": string,"created_at": string,"description": string | null,"id": string,"minutes": number,"source_appointment_id": string | null,"status": string,"therapist_id": string,"updated_at": string,"work_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"clinic_id": string,"created_at"?: string,"description"?: string | null,"id"?: string,"minutes": number,"source_appointment_id"?: string | null,"status"?: string,"therapist_id": string,"updated_at"?: string,"work_date": string
                  }
                  Update: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"clinic_id"?: string,"created_at"?: string,"description"?: string | null,"id"?: string,"minutes"?: number,"source_appointment_id"?: string | null,"status"?: string,"therapist_id"?: string,"updated_at"?: string,"work_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "overtime_records_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "overtime_records_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "overtime_records_source_appointment_id_fkey"
      columns: ["source_appointment_id"]
isOneToOne: true
      referencedRelation: "appointments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "overtime_records_therapist_id_fkey"
      columns: ["therapist_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"package_definitions": {
                  Row: {
                    "clinic_id": string,"created_at": string,"id": string,"is_active": boolean,"name": string,"price": number,"session_count": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "clinic_id": string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"price": number,"session_count": number,"updated_at"?: string
                  }
                  Update: {
                    "clinic_id"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"price"?: number,"session_count"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "package_definitions_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    }
                  ]
                },"patient_measurements": {
                  Row: {
                    "clinic_id": string,"created_at": string,"id": string,"kind": string,"measured_at": string,"note": string | null,"patient_id": string,"recorded_by": string | null,"unit": string,"updated_at": string,"value": number
                  }
                  ComputedFields: never
                  Insert: {
                    "clinic_id": string,"created_at"?: string,"id"?: string,"kind": string,"measured_at"?: string,"note"?: string | null,"patient_id": string,"recorded_by"?: string | null,"unit": string,"updated_at"?: string,"value": number
                  }
                  Update: {
                    "clinic_id"?: string,"created_at"?: string,"id"?: string,"kind"?: string,"measured_at"?: string,"note"?: string | null,"patient_id"?: string,"recorded_by"?: string | null,"unit"?: string,"updated_at"?: string,"value"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "patient_measurements_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_measurements_patient_id_fkey"
      columns: ["patient_id"]
isOneToOne: false
      referencedRelation: "patient_balances"
      referencedColumns: ["patient_id"]
    },{
      foreignKeyName: "patient_measurements_patient_id_fkey"
      columns: ["patient_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_measurements_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"patient_packages": {
                  Row: {
                    "clinic_id": string,"created_at": string,"id": string,"package_definition_id": string | null,"patient_id": string,"price": number,"purchased_at": string,"status": string,"total_sessions": number,"updated_at": string,"used_sessions": number
                  }
                  ComputedFields: never
                  Insert: {
                    "clinic_id": string,"created_at"?: string,"id"?: string,"package_definition_id"?: string | null,"patient_id": string,"price": number,"purchased_at"?: string,"status"?: string,"total_sessions": number,"updated_at"?: string,"used_sessions"?: number
                  }
                  Update: {
                    "clinic_id"?: string,"created_at"?: string,"id"?: string,"package_definition_id"?: string | null,"patient_id"?: string,"price"?: number,"purchased_at"?: string,"status"?: string,"total_sessions"?: number,"updated_at"?: string,"used_sessions"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "patient_packages_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_packages_package_definition_id_fkey"
      columns: ["package_definition_id"]
isOneToOne: false
      referencedRelation: "package_definitions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_packages_patient_id_fkey"
      columns: ["patient_id"]
isOneToOne: false
      referencedRelation: "patient_balances"
      referencedColumns: ["patient_id"]
    },{
      foreignKeyName: "patient_packages_patient_id_fkey"
      columns: ["patient_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id"]
    }
                  ]
                },"patients": {
                  Row: {
                    "birth_date": string | null,"clinic_id": string,"created_at": string,"diagnosis": string | null,"full_name": string,"gender": string | null,"id": string,"initial_assessment": Json | null,"is_active": boolean,"notes": string | null,"patient_number": number,"phone": string | null,"primary_therapist_id": string | null,"sms_opt_out": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "birth_date"?: string | null,"clinic_id": string,"created_at"?: string,"diagnosis"?: string | null,"full_name": string,"gender"?: string | null,"id"?: string,"initial_assessment"?: Json | null,"is_active"?: boolean,"notes"?: string | null,"patient_number"?: number,"phone"?: string | null,"primary_therapist_id"?: string | null,"sms_opt_out"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "birth_date"?: string | null,"clinic_id"?: string,"created_at"?: string,"diagnosis"?: string | null,"full_name"?: string,"gender"?: string | null,"id"?: string,"initial_assessment"?: Json | null,"is_active"?: boolean,"notes"?: string | null,"patient_number"?: number,"phone"?: string | null,"primary_therapist_id"?: string | null,"sms_opt_out"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "patients_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patients_primary_therapist_id_fkey"
      columns: ["primary_therapist_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount": number,"clinic_id": string,"created_at": string,"id": string,"idempotency_key": string | null,"method": string,"note": string | null,"paid_at": string,"patient_package_id": string,"received_by": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"clinic_id": string,"created_at"?: string,"id"?: string,"idempotency_key"?: string | null,"method"?: string,"note"?: string | null,"paid_at"?: string,"patient_package_id": string,"received_by"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"clinic_id"?: string,"created_at"?: string,"id"?: string,"idempotency_key"?: string | null,"method"?: string,"note"?: string | null,"paid_at"?: string,"patient_package_id"?: string,"received_by"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_patient_package_id_fkey"
      columns: ["patient_package_id"]
isOneToOne: false
      referencedRelation: "patient_packages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_received_by_fkey"
      columns: ["received_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "activated_at": string | null,"clinic_id": string,"created_at": string,"deactivated_at": string | null,"employment_type": string,"full_name": string,"id": string,"invited_at": string | null,"is_active": boolean,"role": string,"title": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activated_at"?: string | null,"clinic_id": string,"created_at"?: string,"deactivated_at"?: string | null,"employment_type"?: string,"full_name": string,"id"?: string,"invited_at"?: string | null,"is_active"?: boolean,"role": string,"title"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "activated_at"?: string | null,"clinic_id"?: string,"created_at"?: string,"deactivated_at"?: string | null,"employment_type"?: string,"full_name"?: string,"id"?: string,"invited_at"?: string | null,"is_active"?: boolean,"role"?: string,"title"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    }
                  ]
                },"rooms": {
                  Row: {
                    "capacity": number,"clinic_id": string,"created_at": string,"floor_id": string,"id": string,"is_active": boolean,"name": string,"room_type": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity"?: number,"clinic_id": string,"created_at"?: string,"floor_id": string,"id"?: string,"is_active"?: boolean,"name": string,"room_type"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "capacity"?: number,"clinic_id"?: string,"created_at"?: string,"floor_id"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"room_type"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rooms_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rooms_floor_id_fkey"
      columns: ["floor_id"]
isOneToOne: false
      referencedRelation: "floors"
      referencedColumns: ["id"]
    }
                  ]
                },"session_notes": {
                  Row: {
                    "appointment_id": string,"assessment": string | null,"author_id": string,"clinic_id": string,"created_at": string,"finalized_at": string | null,"id": string,"is_substitute": boolean,"objective": string | null,"patient_id": string,"plan": string | null,"status": string,"subjective": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "appointment_id": string,"assessment"?: string | null,"author_id": string,"clinic_id": string,"created_at"?: string,"finalized_at"?: string | null,"id"?: string,"is_substitute"?: boolean,"objective"?: string | null,"patient_id": string,"plan"?: string | null,"status"?: string,"subjective"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "appointment_id"?: string,"assessment"?: string | null,"author_id"?: string,"clinic_id"?: string,"created_at"?: string,"finalized_at"?: string | null,"id"?: string,"is_substitute"?: boolean,"objective"?: string | null,"patient_id"?: string,"plan"?: string | null,"status"?: string,"subjective"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "session_notes_appointment_id_fkey"
      columns: ["appointment_id"]
isOneToOne: true
      referencedRelation: "appointments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "session_notes_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "session_notes_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "session_notes_patient_id_fkey"
      columns: ["patient_id"]
isOneToOne: false
      referencedRelation: "patient_balances"
      referencedColumns: ["patient_id"]
    },{
      foreignKeyName: "session_notes_patient_id_fkey"
      columns: ["patient_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id"]
    }
                  ]
                },"sms_logs": {
                  Row: {
                    "appointment_id": string | null,"clinic_id": string,"delivery_checked_at": string | null,"delivery_code": string | null,"delivery_detail": string | null,"delivery_status": string | null,"error": string | null,"id": number,"kind": string,"message": string,"patient_id": string | null,"phone_masked": string,"provider": string | null,"provider_message_id": string | null,"sent_at": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "appointment_id"?: string | null,"clinic_id": string,"delivery_checked_at"?: string | null,"delivery_code"?: string | null,"delivery_detail"?: string | null,"delivery_status"?: string | null,"error"?: string | null,"id"?: never,"kind"?: string,"message": string,"patient_id"?: string | null,"phone_masked": string,"provider"?: string | null,"provider_message_id"?: string | null,"sent_at"?: string,"status": string
                  }
                  Update: {
                    "appointment_id"?: string | null,"clinic_id"?: string,"delivery_checked_at"?: string | null,"delivery_code"?: string | null,"delivery_detail"?: string | null,"delivery_status"?: string | null,"error"?: string | null,"id"?: never,"kind"?: string,"message"?: string,"patient_id"?: string | null,"phone_masked"?: string,"provider"?: string | null,"provider_message_id"?: string | null,"sent_at"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sms_logs_appointment_id_fkey"
      columns: ["appointment_id"]
isOneToOne: false
      referencedRelation: "appointments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sms_logs_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sms_logs_patient_id_fkey"
      columns: ["patient_id"]
isOneToOne: false
      referencedRelation: "patient_balances"
      referencedColumns: ["patient_id"]
    },{
      foreignKeyName: "sms_logs_patient_id_fkey"
      columns: ["patient_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id"]
    }
                  ]
                },"work_schedules": {
                  Row: {
                    "clinic_id": string,"created_at": string,"ends_at": string,"id": string,"starts_at": string,"therapist_id": string,"updated_at": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "clinic_id": string,"created_at"?: string,"ends_at": string,"id"?: string,"starts_at": string,"therapist_id": string,"updated_at"?: string,"weekday": number
                  }
                  Update: {
                    "clinic_id"?: string,"created_at"?: string,"ends_at"?: string,"id"?: string,"starts_at"?: string,"therapist_id"?: string,"updated_at"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "work_schedules_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_schedules_therapist_id_fkey"
      columns: ["therapist_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "patient_balances": {
                  Row: {
                    "balance_due": number | null,"clinic_id": string,"patient_id": string,"remaining_sessions": number | null,"total_sessions": number | null,"used_sessions": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "patients_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    }
                  ]
                },"room_labels": {
                  Row: {
                    "capacity": number,"clinic_id": string,"floor_id": string,"floor_name": string,"floor_no": number,"is_active": boolean,"label": string | null,"room_id": string,"room_name": string,"room_no": number,"room_type": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "rooms_clinic_id_fkey"
      columns: ["clinic_id"]
isOneToOne: false
      referencedRelation: "clinics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rooms_floor_id_fkey"
      columns: ["floor_id"]
isOneToOne: false
      referencedRelation: "floors"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "accessible_patient_ids":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"admin_invite_employee":
{ Args: { "p_actor": string,"p_employment_type": string,"p_full_name": string,"p_role": string,"p_schedule"?: Json,"p_title": string,"p_user_id": string }; Returns: string
                           },
"admin_reinvite_employee":
{ Args: { "p_actor": string,"p_profile_id": string }; Returns: string
                           },
"admin_set_employee_status":
{ Args: { "p_active": boolean,"p_actor": string,"p_profile_id": string }; Returns: {
              "future_appointments": number,"user_id": string
            }[]
                           },
"apply_delivery_report":
{ Args: { "p_code": string,"p_detail": string,"p_id": number,"p_status": string }; Returns: undefined
                           },
"approve_overtime":
{ Args: { "p_approved": boolean,"p_overtime_id": string }; Returns: undefined
                           },
"can_access_patient":
{ Args: { "p_patient_id": string }; Returns: boolean
                           },
"cancellation_candidates":
{ Args: { "p_within"?: string }; Returns: {
              "appointment_id": string,"clinic_id": string,"clinic_name": string,"clinic_timezone": string,"local_time": string,"patient_id": string,"patient_name": string,"phone": string,"phone_masked": string,"queue_position": number,"starts_at": string
            }[]
                           },
"clear_clinic_sms_credentials":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"clinic_sms_config":
{ Args: { "p_clinic": string }; Returns: {
              "password": string,"provider": string,"sender": string,"username": string
            }[]
                           },
"clinic_sms_status":
{ Args: Record<PropertyKey, never>; Returns: {
              "configured": boolean,"provider": string,"sender": string,"updated_at": string,"username": string
            }[]
                           },
"create_appointment_series":
{ Args: { "p_duration_minutes": number,"p_occurrences"?: number,"p_patient_id": string,"p_room_id": string,"p_start_date": string,"p_therapist_id": string,"p_time": string,"p_weekdays"?: (number)[] }; Returns: {
              "appointment_id": string,"created": boolean,"reason": string,"starts_at": string
            }[]
                           },
"current_clinic_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"current_profile":
{ Args: Record<PropertyKey, never>; Returns: {
              "activated_at": string | null,
"clinic_id": string,
"created_at": string,
"deactivated_at": string | null,
"employment_type": string,
"full_name": string,
"id": string,
"invited_at": string | null,
"is_active": boolean,
"role": string,
"title": string | null,
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"current_profile_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"current_profile_role":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"employee_emails":
{ Args: Record<PropertyKey, never>; Returns: {
              "email": string,"profile_id": string
            }[]
                           },
"employee_record_summary":
{ Args: { "p_profile_id": string }; Returns: {
              "appointment_actions": number,"ended_at": string,"last_sign_in_at": string,"payment_records": number,"session_notes": number,"started_at": string
            }[]
                           },
"format_tr_number":
{ Args: { "p_value": number }; Returns: string
                           },
"generate_daily_agenda":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"generate_daily_summary":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"generate_note_reminders":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"get_cancellation_targets":
{ Args: { "p_within"?: string }; Returns: {
              "appointment_id": string,"clinic_id": string,"clinic_name": string,"clinic_timezone": string,"local_time": string,"patient_id": string,"patient_name": string,"phone": string,"phone_masked": string,"starts_at": string
            }[]
                           },
"get_day_summary":
{ Args: { "p_date": string }; Returns: {
              "cancelled_count": number,"completed_count": number,"ending_package_patients": number,"pending_payment_patients": number,"pending_payment_total": number,"session_count": number
            }[]
                           },
"get_monthly_revenue":
{ Args: { "p_months"?: number }; Returns: {
              "collected": number,"month": string,"sessions_delivered": number
            }[]
                           },
"get_patient_timeline":
{ Args: { "p_patient_id": string }; Returns: {
              "entity_id": string,"event_type": string,"occurred_at": string,"payload": Json
            }[]
                           },
"get_reminder_targets":
{ Args: { "p_date": string }; Returns: {
              "appointment_id": string,"clinic_id": string,"clinic_name": string,"clinic_timezone": string,"local_time": string,"patient_id": string,"patient_name": string,"phone": string,"phone_masked": string,"starts_at": string
            }[]
                           },
"get_revenue_summary":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "collected": number,"new_patients": number,"outstanding": number,"outstanding_patients": number,"packages_sold": number,"packages_value": number,"payment_count": number,"sessions_delivered": number
            }[]
                           },
"get_team_overview":
{ Args: { "p_week_start": string }; Returns: {
              "current_patient_name": string,"current_room_label": string,"employment_type": string,"full_name": string,"next_room_label": string,"next_starts_at": string,"pending_overtime_minutes": number,"planned_minutes": number,"shift_ends_at": string,"shift_starts_at": string,"therapist_id": string,"title": string,"today_cancelled": number,"today_sessions": number,"worked_minutes": number
            }[]
                           },
"get_therapist_week":
{ Args: { "p_therapist_id": string,"p_week_start": string }; Returns: {
              "day": string,"overtime_minutes": number,"planned_minutes": number,"session_count": number,"worked_minutes": number
            }[]
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"log_patient_access":
{ Args: { "p_patient_id": string }; Returns: undefined
                           },
"log_patient_export":
{ Args: { "p_include_financials": boolean,"p_patient_id": string }; Returns: string
                           },
"log_patient_timeline_view":
{ Args: { "p_patient_id": string }; Returns: undefined
                           },
"mark_all_notifications_read":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"mark_notifications_pushed":
{ Args: { "p_ids": (string)[] }; Returns: number
                           },
"mask_phone":
{ Args: { "p_phone": string }; Returns: string
                           },
"my_sms_usage":
{ Args: Record<PropertyKey, never>; Returns: {
              "daily_limit": number,"monthly_limit": number,"used_month": number,"used_today": number
            }[]
                           },
"notification_local_time":
{ Args: { "p_at": string,"p_clinic": string }; Returns: string
                           },
"notification_patient_name":
{ Args: { "p_patient_id": string }; Returns: string
                           },
"patient_display_no":
{ Args: { "p_patient_id": string }; Returns: string
                           },
"pending_delivery_reports":
{ Args: { "p_limit"?: number }; Returns: {
              "clinic_id": string,"id": number,"provider": string,"provider_message_id": string
            }[]
                           },
"pending_push_notifications":
{ Args: { "p_limit"?: number }; Returns: {
              "deep_link": string,"id": string,"push_body": string,"push_title": string,"recipient_id": string,"tokens": (string)[],"type": string
            }[]
                           },
"profile_by_email":
{ Args: { "p_email": string }; Returns: {
              "activated_at": string,"clinic_id": string,"profile_id": string
            }[]
                           },
"queue_notification":
{ Args: { "p_body": string,"p_dedupe_key"?: string,"p_deep_link"?: string,"p_recipient": string,"p_title": string,"p_type": string }; Returns: string
                           },
"release_stale_sms_claims":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"reminder_candidates":
{ Args: { "p_date": string }; Returns: {
              "appointment_id": string,"clinic_id": string,"clinic_name": string,"clinic_timezone": string,"local_time": string,"patient_id": string,"patient_name": string,"phone": string,"phone_masked": string,"queue_position": number,"starts_at": string
            }[]
                           },
"report_sms_failures":
{ Args: { "p_date": string }; Returns: number
                           },
"set_clinic_sms_credentials":
{ Args: { "p_password": string,"p_provider": string,"p_sender": string,"p_username": string }; Returns: undefined
                           },
"sms_quota_report":
{ Args: { "p_date": string }; Returns: {
              "allowed": number,"clinic_id": string,"clinic_name": string,"daily_limit": number,"eligible": number,"monthly_limit": number,"used_month": number,"used_today": number,"withheld": number
            }[]
                           },
"sms_usage":
{ Args: { "p_clinic": string }; Returns: {
              "daily_limit": number,"monthly_limit": number,"used_month": number,"used_today": number
            }[]
                           },
"unread_notification_count":
{ Args: Record<PropertyKey, never>; Returns: number
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const

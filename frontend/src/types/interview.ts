export type DifficultyLevel = "Easy" | "Medium" | "Hard";

export type InterviewStatus = "active" | "completed";

export type RecommendationType = "Pass" | "Fail";

export type PerformanceCategory = "Excellent" | "Good" | "Adequate" | "Weak";

export interface ChatMessage {
  id: string;
  role: "assistant" | "user";
  content: string;
}

export interface StartInterviewRequest {
  topic: string;
  difficulty: DifficultyLevel;
}

export interface StartInterviewResponse {
  interview_id: string;
  topic: string;
  difficulty: DifficultyLevel;
  status: InterviewStatus;
  message: string;
  question_count: number;
  max_questions: number;
  max_duration_seconds: number;
  started_at: string;
}

export interface InterviewStateResponse {
  interview_id: string;
  topic: string;
  difficulty: DifficultyLevel;
  status: InterviewStatus;
  messages: Array<{ role: "assistant" | "user"; content: string }>;
  question_count: number;
  max_questions: number;
  max_duration_seconds: number;
  started_at: string;
  elapsed_seconds: number;
}

export interface SendMessageRequest {
  interview_id: string;
  answer: string;
  client_message_id?: string;
}

export interface SendMessageResponse {
  interview_id: string;
  message: string;
  is_complete: boolean;
  status: InterviewStatus;
  question_count: number;
  max_questions: number;
  elapsed_seconds: number;
}

export interface EndInterviewRequest {
  interview_id: string;
}

export interface EndInterviewResponse {
  interview_id: string;
  status: InterviewStatus;
  elapsed_seconds: number;
}

export interface GenerateReportRequest {
  interview_id: string;
}

export interface InterviewReport {
  interview_id: string;
  topic: string;
  difficulty: DifficultyLevel;
  score: number;
  strengths: string;
  weaknesses: string;
  revision_areas: string;
  verdict: string;
  recommendation: RecommendationType;
  performance_category: PerformanceCategory;
  pass_threshold: number;
}

export interface StoredInterviewSession {
  interview_id: string;
  topic: string;
  difficulty: DifficultyLevel;
  status: InterviewStatus;
  messages: ChatMessage[];
  question_count: number;
  max_questions: number;
  max_duration_seconds: number;
  started_at: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  created_at: string;
}

export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthTokenResponse {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  user: AuthUser;
}

export interface LogoutResponse {
  message: string;
}

export interface User {
  id: string;
  email: string;
  handle: string | null;
  role?: string;
}

export interface UserActivity {
  tokensUsed: number;
  nodesCreated: number;
  classroomsAttended: number;
  projectsAccessed: string[];
  lastActive: string;
}

export interface UserRecord extends User {
  activity: UserActivity;
  role: "admin" | "user";
  grantedAt: string | null;
}

export interface ActivitySnapshot {
  totalUsers: number;
  totalTokensUsed: number;
  totalNodesCreated: number;
  totalClassroomsAttended: number;
  activeProjects: string[];
  recentSignups: UserRecord[];
}

export interface AppError {
  statusCode: number;
  message: string;
}

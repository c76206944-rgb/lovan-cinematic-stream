import { registerPlugin } from "@capacitor/core";

export type NativePickedVideo = {
  uri: string;
  name: string;
  size: number;
  mimeType: string;
};

export type NativeUploadStatus = {
  state: "idle" | "uploading" | "complete" | "failed" | "cancelled";
  progress: number;
  path: string;
  error: string;
};

type NativeUploadPlugin = {
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  pickVideo(): Promise<NativePickedVideo>;
  startUpload(options: {
    uri: string;
    baseUrl: string;
    accessToken: string;
    refreshToken: string;
    supabaseUrl: string;
    apikey: string;
    path: string;
    uploadId: string;
    size: number;
    contentType: string;
  }): Promise<{ started: boolean }>;
  getStatus(): Promise<NativeUploadStatus>;
  resumeUpload(): Promise<void>;
  cancelUpload(): Promise<void>;
  addListener(eventName: "uploadUpdate", listener: (event: NativeUploadStatus) => void): Promise<{ remove: () => void }>;
};

export const NativeUpload = registerPlugin<NativeUploadPlugin>("NativeUpload");

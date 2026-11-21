import { ApiError, apiRequest } from "./client";

export type DescriptionImageUpload = {
  id: number;
  url: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  sizeBytes: number;
};

type DescriptionImageUploadResponse = {
  image: DescriptionImageUpload;
};

const uploadDescriptionImage = async (path: string, file: File) => {
  const formData = new FormData();
  formData.append("image", file, file.name);

  const response = await apiRequest<DescriptionImageUploadResponse>({
    method: "POST",
    path,
    body: formData,
  });
  const { image } = response;

  if (
    !image ||
    !Number.isSafeInteger(image.id) ||
    image.id <= 0 ||
    image.url !== `/api/description-images/${image.id}` ||
    !["image/jpeg", "image/png", "image/webp"].includes(image.mimeType) ||
    !Number.isSafeInteger(image.sizeBytes) ||
    image.sizeBytes <= 0
  ) {
    throw new ApiError("The image upload response was invalid.", 500);
  }

  return image;
};

export const uploadProjectDescriptionImage = (projectId: number, file: File) =>
  uploadDescriptionImage(`/api/description-images/project/${projectId}`, file);

export const uploadTaskDescriptionImage = (taskId: number, file: File) =>
  uploadDescriptionImage(`/api/description-images/task/${taskId}`, file);

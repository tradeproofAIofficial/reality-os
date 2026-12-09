import * as ImagePicker from "expo-image-picker";

export async function chooseEvidence() {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new Error("Photo library permission is required.");

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images", "videos"],
    allowsMultipleSelection: true,
    quality: 0.8
  });

  if (result.canceled) return [];
  return result.assets;
}

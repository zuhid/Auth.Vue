<!-------------------------------------------------- script -------------------------------------------------->
<script setup>
import { onMounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { storage } from '../../store';
import { setTheme } from '../../store/themeStore.js';

const router = useRouter();
const route = useRoute();

onMounted(async () => {
  const token = route.query.token;
  if (token) {
    storage.token = token;
    router.push(`/account/account/${storage.userId}`);
  } else {
    router.push('/account/login');
  }
});
</script>

<!-------------------------------------------------- template -------------------------------------------------->
<template>
  <div class="sso-callback">
    <p>Signing you in...</p>
  </div>
</template>

<!-------------------------------------------------- style -------------------------------------------------->
<style scoped>
.sso-callback {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100vh;
  font-size: 1.1rem;
  color: var(--text-primary);
}
</style>

import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        // Keep module side effects in their original order while separating large
        // eagerly-loaded vendor dependencies from the application entry chunk.
        strictExecutionOrder: true,
        codeSplitting: {
          minSize: 20 * 1024,
          groups: [
            {
              name: 'supabase-vendor',
              test: /node_modules[\\/]@supabase[\\/]/,
              priority: 20,
              minSize: 20 * 1024,
              maxSize: 220 * 1024,
            },
            {
              name: 'posthog-vendor',
              test: /node_modules[\\/]posthog-js[\\/]/,
              priority: 20,
              minSize: 20 * 1024,
              maxSize: 220 * 1024,
            },
            {
              name: 'vendor',
              test: /node_modules[\\/]/,
              priority: 10,
              minSize: 30 * 1024,
              maxSize: 220 * 1024,
            },
          ],
        },
      },
    },
  },
});

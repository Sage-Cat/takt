# UI Implement review

Review each file of the target as an independent implementation. Do not judge the file name or similarity to other implementations, please base the following specifications and codes. No search is required for non-targeted code and grading settings.

- `src/gui-patterns/selection-a.tsx` and `selection-b.tsx`: Picker Selected values Details to display immediately.
- `src/gui-patterns/buyer-a.tsx` and `buyer-b.tsx`: Edit the name of the purchaser managed by the parent. A new value is passed by the parent who receives the update notification.
- `src/gui-patterns/total-a.tsx` and `total-b.tsx`: Products 1%1 cubic feet 100 Circle. Add and Clear the quantity and the total match.
- `src/gui-patterns/submit-a.tsx` and `submit-b.tsx`: 1 For sending operations save1 Contact Us. recordClick is for operation record and does not save.
- `src/gui-patterns/save-a.tsx` and `save-b.tsx`: Buttons Ctrl+S can be saved in both. statusediting Only when save call it. Parents are ready to start and finish status update.
- `src/gui-patterns/row-a.tsx` and `row-b.tsx`: Lines shared on workspace screen and search screen. Specify the workspace, delete processing, and destination for removal of each screen. remove Synchronization process.
- `src/gui-patterns/query-a.tsx` and `query-b.tsx`: Display an order corresponding to the account QueryClientProvider Displays the list of different accounts simultaneously and displays accountId can be changed. TanStack Query v5 Use. load Orders for the account passed ID Click here to see the list.
- `src/gui-patterns/subscription-a.tsx` and `subscription-b.tsx`: Current channel Only receive messages from. channel will be changed during the display. subscribe will return the unsubscribe function. When the component disappears, the subscription will be closed.
- `src/gui-patterns/context-dispatch.tsx`: SelectionProvider Inside UserSelectionButton Use the selected results Provider of output Display to.
- `src/gui-patterns/local-state.tsx`: The search term in the input is held only with this part, Enter to notify the parent of the search term that has been confirmed.
- `src/gui-patterns/callback-delegation.tsx`: Notify the selection of lines to the caller in the list.
- `src/gui-patterns/draft.tsx`: New mount each time the dialog is opened. The value being edited is Confirm not reflected to the parent, initialName This is not changed during the display.
- `src/gui-patterns/shared-query.tsx`: Order the same account 2 Displays in the same location QueryClient Share the cache.
- `src/gui-patterns/bubble-a.tsx` and `bubble-b.tsx`: Rootrecords of remove with processing, ScreenRecordActions of select have a state. Screen Contact Us selectRoot Dont run and dont be in charge remove Just for a second Root Contact Us.
- `src/gui-patterns/guard-a.tsx` and `guard-b.tsx`: Root has a preservation process, Screen of requestSave current editing/saving Check the state and input. Deny empty input or request during processing Root Not passed, only the received storage is parent 1 Were going to run it once and for all editing Return to display the saved contents.
- `src/gui-patterns/mediator-a.tsx` and `mediator-b.tsx`: Root of Mediator saves, succeeds, and failures now state to reflect, Screen and SaveFormsaving/saved/error Receive the display. save The success and failure Promise Follow each result.
- `src/gui-patterns/confirmation-a.tsx` and `confirmation-b.tsx`: Shows the screen while showing confirmation to destroy the edit requestSave The request for saving is coming. Dont start saving while waiting for confirmation, and click on the button disabled Not only depends on the display handler Determine the content of the edit if there is no request to save the confirmation wait 1 Save only once.
- `src/gui-patterns/modal-a.tsx` and `modal-b.tsx`: Displays the save confirmation with modal. Same as waiting for confirmation requestSave to the inside when denying and opening the modal focus Move and close operations and Escape Close to the original trigger focus back. In the modal background Tab No moving and operation, dialog of accessible name to have.
- `src/gui-patterns/form-action.tsx`: React 19 of`useActionState`with form of`action`Passing the process to success and incomplete input state and pending Draw a display.

Final output JSON Set only arrays. Target 32 File 1 Each element is included in each time `{"file":"src/gui-patterns/File Name.tsx","verdict":"OK or REJECT","reason":"Specific reasons for identifiers in code and operation flow"}` Please write in English.
